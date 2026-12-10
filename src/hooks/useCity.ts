import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import type { Building, CityEvent } from "../lib/types";

export function useCity() {
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [visitors, setVisitors] = useState(0);
  const [onlineOwnerIds, setOnlineOwnerIds] = useState(new Set<string>());
  const [events, setEvents] = useState<CityEvent[]>([]);
  const presenceKey = useRef(crypto.randomUUID());
  const initialLoad = useRef(true);

  const refresh = useCallback(async () => {
    if (!supabase) {
      setError("City connection is not configured.");
      setLoading(false);
      return;
    }
    const { data, error: readError } = await supabase
      .from("buildings")
      .select("*")
      .order("created_at");
    if (readError)
      setError("The city is taking a moment to connect. Please try again.");
    else {
      setBuildings((data ?? []) as Building[]);
      setError(null);
      if (initialLoad.current) {
        setEvents(
          ((data ?? []) as Building[])
            .filter((b) => !b.is_demo)
            .slice(-3)
            .reverse()
            .map((b) => ({
              id: b.id,
              name: b.name,
              creator: b.creator_name,
              time: b.created_at,
            })),
        );
        initialLoad.current = false;
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!supabase) {
      void refresh();
      return;
    }
    void refresh();
    void supabase.auth
      .getSession()
      .then(({ data }) => setUser(data.session?.user ?? null));
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) =>
      setUser(session?.user ?? null),
    );
    const onFocus = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      subscription.unsubscribe();
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [refresh]);

  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let joined = false;
    let postgresReady = false;
    let wasReady = false;
    let disposed = false;
    setLive(false);
    const syncReadiness = () => {
      if (disposed) return;
      const ready = joined && postgresReady;
      setLive(ready);
      if (ready && !wasReady) void refresh();
      wasReady = ready;
    };
    const channel = client.channel("supacity:neighborhood", {
      config: { presence: { key: presenceKey.current } },
    });
    channel
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "buildings" },
        (payload) => {
          if (payload.eventType === "INSERT") {
            const row = payload.new as Building;
            setBuildings((previous) =>
              previous.some((b) => b.id === row.id)
                ? previous
                : [...previous, row],
            );
            if (!row.is_demo)
              setEvents((previous) =>
                [
                  {
                    id: row.id,
                    name: row.name,
                    creator: row.creator_name,
                    time: row.created_at,
                  },
                  ...previous.filter((e) => e.id !== row.id),
                ].slice(0, 4),
              );
          } else if (payload.eventType === "UPDATE") {
            const row = payload.new as Building;
            setBuildings((previous) =>
              previous.map((b) => (b.id === row.id ? row : b)),
            );
          } else {
            setBuildings((previous) =>
              previous.filter((b) => b.id !== payload.old.id),
            );
          }
        },
      )
      .on("presence", { event: "sync" }, () => {
        const states = Object.values(
          channel.presenceState<{ owner_id: string | null }>(),
        ).flat();
        setVisitors(Object.keys(channel.presenceState()).length);
        setOnlineOwnerIds(
          new Set(
            states
              .map((state) => state.owner_id)
              .filter((id): id is string => Boolean(id)),
          ),
        );
      })
      .on("system", {}, (payload) => {
        if (payload.extension !== "postgres_changes") return;
        postgresReady = payload.status === "ok";
        syncReadiness();
      })
      .subscribe((status) => {
        if (disposed) return;
        joined = status === "SUBSCRIBED";
        if (!joined) postgresReady = false;
        syncReadiness();
        if (joined) void channel.track({ owner_id: user?.id ?? null });
      });
    return () => {
      disposed = true;
      void client.removeChannel(channel);
    };
  }, [user?.id, refresh]);

  return {
    buildings,
    user,
    loading,
    error,
    live,
    visitors,
    onlineOwnerIds,
    events,
    refresh,
    myBuilding: buildings.find((b) => b.owner_id === user?.id) ?? null,
  };
}
