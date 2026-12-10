import {
  Component,
  Suspense,
  lazy,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  CircleHelp,
  Copy,
  Hammer,
  Heart,
  Home,
  Leaf,
  LoaderCircle,
  MapPin,
  Moon,
  MousePointer2,
  Plus,
  RotateCcw,
  Share2,
  Sparkles,
  Store,
  Sun,
  Trash2,
  Trees,
  Users,
  WandSparkles,
  X,
  Zap,
  Building2,
} from "lucide-react";
import { useCity } from "./hooks/useCity";
import { ensureUser, supabase } from "./lib/supabase";
import {
  PALETTE,
  PREVIEW_BUILDINGS,
  PROMPTS,
  TEMPLATES,
  designFromPrompt,
} from "./lib/designs";
import type {
  Building,
  BuildingDesign,
  BuildingKind,
  DesignResult,
} from "./lib/types";

const CityScene = lazy(() => import("./components/CityScene"));
const KIND_LABELS: Record<BuildingKind, string> = {
  house: "Cozy home",
  shop: "Corner shop",
  tower: "Little tower",
  pavilion: "Dreamy dome",
};
const KIND_ICONS = {
  house: Home,
  shop: Store,
  tower: Building2,
  pavilion: Trees,
};
const INITIAL_PROMPT =
  "A cozy peach house with a terracotta roof and a little chimney";

class SceneBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div className="scene-fallback">
        <Trees size={42} />
        <h3>This little world needs WebGL</h3>
        <p>
          Try a recent browser with hardware acceleration enabled. You can still
          browse the neighborhood below.
        </p>
        <button className="button secondary" onClick={() => location.reload()}>
          Try again
        </button>
      </div>
    ) : (
      this.props.children
    );
  }
}

function HowItWorks({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="how-dialog"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <button
        className="icon-button dialog-close"
        aria-label="Close how it works"
        onClick={onClose}
      >
        <X size={20} />
      </button>
      <div className="section-kicker">
        <Sparkles size={14} /> A LITTLE COLLECTIVE IMAGINATION
      </div>
      <h2>
        Your idea. <em>Our skyline.</em>
      </h2>
      <p className="dialog-intro">
        A shared miniature world, built by people like you. Every new building
        makes the neighborhood a little more interesting.
      </p>
      <div className="how-step">
        <span>01</span>
        <div>
          <h3>Dream up your place</h3>
          <p>
            A moonlit bookshop? A house for your plants? Describe it, or pick a
            ready-made style.
          </p>
        </div>
      </div>
      <div className="how-step">
        <span>02</span>
        <div>
          <h3>Find your little corner</h3>
          <p>
            Choose an empty plot, make the design your own, and move in.
            Everyone sees it appear live.
          </p>
        </div>
      </div>
      <div className="how-step">
        <span>03</span>
        <div>
          <h3>Make yourself at home</h3>
          <p>
            Your building stays in the city. Come back in the same browser to
            give it a new look.
          </p>
        </div>
      </div>
      <div className="how-foot">
        <Zap size={18} fill="currentColor" />
        <span>
          One shared city. Real-time connections.
          <br />
          <strong>Powered by Supabase.</strong>
        </span>
      </div>
      <button className="button primary full-width" onClick={onClose}>
        Sounds like my kind of place <ArrowRight size={17} />
      </button>
    </dialog>
  );
}

export default function App() {
  const city = useCity();
  const [panel, setPanel] = useState<"home" | "build" | "inspect">("home");
  const [selectedPlot, setSelectedPlot] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [daylight, setDaylight] = useState(true);
  const [resetKey, setResetKey] = useState(0);
  const [showHelp, setShowHelp] = useState(false);
  const [toast, setToast] = useState("");
  const [nickname, setNickname] = useState(() => {
    try {
      return localStorage.getItem("supacity:nickname") ?? "";
    } catch {
      return "";
    }
  });
  const [prompt, setPrompt] = useState(INITIAL_PROMPT);
  const [buildingName, setBuildingName] = useState("My Little Place");
  const [design, setDesign] = useState<BuildingDesign>({ ...TEMPLATES.house });
  const [busy, setBusy] = useState<"design" | "build" | "delete" | null>(null);
  const [formError, setFormError] = useState("");
  const [designSource, setDesignSource] = useState<
    "template" | "ai" | "fallback"
  >("template");
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [designNote, setDesignNote] = useState("");
  const isPreview = Boolean(city.error || city.loading);
  const buildings = isPreview ? PREVIEW_BUILDINGS : city.buildings;
  const selectedBuilding = buildings.find((b) => b.id === selectedId) ?? null;
  const freePlots = Array.from({ length: 36 }, (_, i) => i).filter(
    (plot) => !buildings.some((b) => b.plot === plot),
  );
  const renderedBuildings =
    editing && panel === "build"
      ? buildings.map((b) =>
          b.id === city.myBuilding?.id ? { ...b, design } : b,
        )
      : buildings;

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 4500);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) closePanel();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [busy]);

  function closePanel() {
    setPanel("home");
    setSelectedId(null);
    setSelectedPlot(null);
    setFormError("");
    setConfirmDelete(false);
    setEditing(false);
  }
  function openBuilder(plot?: number) {
    setFormError("");
    setDesignNote("");
    setConfirmDelete(false);
    if (city.myBuilding) {
      const b = city.myBuilding;
      setEditing(true);
      setSelectedPlot(b.plot);
      setSelectedId(b.id);
      setDesign(b.design);
      setBuildingName(b.name);
      setPrompt(b.prompt);
      setNickname(b.creator_name);
    } else {
      setEditing(false);
      setSelectedId(null);
      setSelectedPlot(
        plot ??
          [25, 26, 27, 31, 32, 20, 14, 21, ...freePlots].find((p) =>
            freePlots.includes(p),
          ) ??
          null,
      );
    }
    setPanel("build");
  }
  function selectPlot(plot: number) {
    if (busy) return;
    if (city.myBuilding) {
      setToast(
        "You already have a little place here. You can remix it anytime.",
      );
      openBuilder();
      return;
    }
    if (panel !== "build") openBuilder(plot);
    else setSelectedPlot(plot);
  }
  function selectBuilding(building: Building) {
    if (busy) return;
    setSelectedId(building.id);
    setSelectedPlot(null);
    setPanel("inspect");
    setEditing(false);
    setConfirmDelete(false);
  }
  function chooseKind(kind: BuildingKind) {
    setDesign({ ...TEMPLATES[kind] });
    setDesignSource("template");
    setDesignNote("");
    setBuildingName(KIND_LABELS[kind]);
    setPrompt(
      `A charming ${KIND_LABELS[kind].toLowerCase()} in our miniature neighborhood`,
    );
  }
  function choosePrompt(value: string) {
    const instant = designFromPrompt(value);
    setPrompt(value);
    setDesign(instant.design);
    setBuildingName(instant.name);
    setDesignSource("template");
    setDesignNote("");
    if (panel !== "build") openBuilder();
  }
  async function generateDesign() {
    if (prompt.trim().length < 3) {
      setFormError("Tell us a little more about your dream building.");
      return;
    }
    setBusy("design");
    setFormError("");
    setDesignNote("");
    try {
      await ensureUser();
      const { data, error } = await supabase!.functions.invoke<DesignResult>(
        "design-building",
        { body: { prompt: prompt.trim() } },
      );
      if (error || !data?.design) {
        let reason = "AI is taking a little break.";
        if (error && "context" in error && error.context instanceof Response) {
          try {
            const detail = await error.context.json();
            if (detail.message) reason = detail.message;
          } catch {
            /* Use the friendly default. */
          }
        }
        const instant = designFromPrompt(prompt);
        setDesign(instant.design);
        setBuildingName(instant.name);
        setDesignSource("fallback");
        setDesignNote(
          `${reason} We made a quick design you can customize and build.`,
        );
      } else {
        setDesign(data.design);
        setBuildingName(data.name);
        setDesignSource("ai");
        setToast("A little daydream, ready to become real.");
      }
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : "Something went wrong. Please try again.",
      );
    } finally {
      setBusy(null);
    }
  }
  async function saveBuilding() {
    if (!nickname.trim()) {
      setFormError("What should your neighbors call you?");
      document.getElementById("nickname")?.focus();
      return;
    }
    if (!buildingName.trim()) {
      setFormError("Give your little place a name.");
      return;
    }
    if (!editing && selectedPlot === null) {
      setFormError("Choose an empty plot on the map first.");
      return;
    }
    if (isPreview) {
      setFormError("Wait for the live city to connect before building.");
      return;
    }
    setBusy("build");
    setFormError("");
    try {
      await ensureUser();
      const args = {
        p_creator_name: nickname.trim(),
        p_name: buildingName.trim(),
        p_prompt: prompt.trim().length >= 3 ? prompt.trim() : INITIAL_PROMPT,
        p_design: design,
      };
      const { data, error } = await supabase!.rpc(
        editing ? "update_my_building" : "claim_plot",
        editing ? args : { ...args, p_plot: selectedPlot },
      );
      if (error) throw new Error(error.message);
      try {
        localStorage.setItem("supacity:nickname", nickname.trim());
      } catch {
        /* Ownership remains in the auth session. */
      }
      const result = (Array.isArray(data) ? data[0] : data) as Building;
      await city.refresh();
      setSelectedId(result.id);
      setSelectedPlot(null);
      setPanel("inspect");
      setEditing(false);
      setToast(
        editing
          ? "New look, same lovely neighbor."
          : `Welcome to the neighborhood, ${nickname.trim()}!`,
      );
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : "Your building couldn’t be saved. Please try again.",
      );
      void city.refresh();
    } finally {
      setBusy(null);
    }
  }
  async function deleteBuilding() {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy("delete");
    setFormError("");
    try {
      const { error } = await supabase!.rpc("delete_my_building");
      if (error) throw new Error(error.message);
      await city.refresh();
      closePanel();
      setToast("A fresh start. Your plot is open for a new little dream.");
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : "Couldn’t remove your building.",
      );
    } finally {
      setBusy(null);
    }
  }
  async function shareCity() {
    try {
      await navigator.clipboard.writeText(
        window.location.origin + window.location.pathname,
      );
      setToast("City link copied. Invite someone to move in!");
    } catch {
      setToast("Share this page’s address to invite your neighbors.");
    }
  }

  return (
    <div className={`app ${daylight ? "" : "night"}`}>
      <header className="topbar">
        <button
          className="brand"
          aria-label="SupaCity home"
          onClick={closePanel}
        >
          <img src="/favicon.svg" alt="" />
          <span>
            Supa<span className="brand-light">City</span>
            <small>A LITTLE WORLD, TOGETHER.</small>
          </span>
        </button>
        <nav className="main-nav" aria-label="Main navigation">
          <button
            className={!showHelp ? "active" : ""}
            onClick={() => {
              closePanel();
              setResetKey((n) => n + 1);
            }}
          >
            The city
          </button>
          <button onClick={() => setShowHelp(true)}>
            How it works <ArrowRight size={13} />
          </button>
        </nav>
        <div className="top-actions">
          <span
            className={`connection ${city.live && !city.error ? "connected" : ""}`}
          >
            <i />
            {city.error
              ? "Preview mode"
              : city.live
                ? "A living city"
                : "Connecting"}
          </span>
          <button
            className="icon-button share-button"
            onClick={shareCity}
            aria-label="Copy city link"
          >
            <Share2 size={17} />
          </button>
          <a
            className="github-link"
            href="https://github.com/andreusxcarvalho/supacity"
            target="_blank"
            rel="noreferrer"
          >
            View source <ArrowRight size={13} />
          </a>
        </div>
      </header>

      <main className="city-main">
        <div className="world-stage" aria-label="Interactive miniature city">
          <div className="world-halo" />
          <SceneBoundary>
            <Suspense
              fallback={
                <div className="world-loading">
                  <LoaderCircle className="spin" size={25} />
                  <span>Waking up the neighborhood…</span>
                </div>
              }
            >
              <CityScene
                buildings={renderedBuildings}
                selectedPlot={selectedPlot}
                selectedBuildingId={selectedId}
                onlineOwnerIds={city.onlineOwnerIds}
                onPlotSelect={selectPlot}
                onBuildingSelect={selectBuilding}
                previewDesign={panel === "build" ? design : null}
                daylight={daylight}
                resetKey={resetKey}
              />
            </Suspense>
          </SceneBoundary>
        </div>

        {panel === "home" && (
          <section className="hero-panel">
            <div className="section-kicker">
              <span className="tiny-spark">✳</span> MADE OF LITTLE DAYDREAMS
            </div>
            <h1>
              Small city.
              <br />
              <em>Big imagination.</em>
            </h1>
            <p className="hero-description">
              A ramen shop on the corner. <br />A little home among the clouds.
              <br />
              <strong>What will you bring to the neighborhood?</strong>
            </p>
            <button
              className="button primary hero-cta"
              onClick={() => openBuilder()}
              disabled={freePlots.length === 0 && !city.myBuilding}
            >
              <Plus size={19} />
              {city.myBuilding
                ? "Remix my little place"
                : freePlots.length === 0
                  ? "The neighborhood is full"
                  : "Build your little place"}
              <ArrowRight size={17} />
            </button>
            <p className="tiny-note">
              <Check size={13} /> No signup. Just a little imagination.
            </p>
            <div className="inspiration">
              <span>NEED A LITTLE INSPIRATION?</span>
              <div className="prompt-chips">
                {PROMPTS.slice(0, 3).map((item) => (
                  <button
                    key={item.label}
                    onClick={() => choosePrompt(item.prompt)}
                  >
                    <span>{item.emoji}</span>
                    {item.label}
                    <ChevronRight size={12} />
                  </button>
                ))}
              </div>
            </div>
            <div className="neighbor-note">
              <div className="avatar-stack">
                <span>J</span>
                <span>M</span>
                <span>✿</span>
              </div>
              <div>
                <strong>Every place has a person.</strong>
                <small>Yours is waiting to happen.</small>
              </div>
            </div>
          </section>
        )}

        {panel === "build" && (
          <aside
            className="builder-panel panel"
            aria-label={
              editing ? "Remix your building" : "Create your building"
            }
          >
            <div className="panel-heading">
              <button
                className="text-button"
                onClick={closePanel}
                disabled={Boolean(busy)}
              >
                <ArrowLeft size={14} /> Back to the city
              </button>
              <span className="step-label">YOUR LITTLE CORNER</span>
            </div>
            <h2>
              {editing ? "A fresh little look." : "Make yourself"}
              {!editing && (
                <>
                  <br />
                  <em>right at home.</em>
                </>
              )}
            </h2>
            <p className="panel-description">
              Start with a daydream. We’ll make it a little more tangible.
            </p>
            <label className="field-label" htmlFor="building-prompt">
              What does your place look like? <Sparkles size={13} />
            </label>
            <div className="prompt-input-wrap">
              <textarea
                id="building-prompt"
                maxLength={300}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="A cozy ramen shop with a rooftop garden…"
                disabled={Boolean(busy)}
              />
              <span>{prompt.length}/300</span>
            </div>
            <button
              className="button dream-button full-width"
              onClick={generateDesign}
              disabled={Boolean(busy) || isPreview}
            >
              {busy === "design" ? (
                <LoaderCircle size={17} className="spin" />
              ) : (
                <WandSparkles size={17} />
              )}
              {busy === "design"
                ? "Dreaming up your place…"
                : "Dream it up with AI"}
              <Sparkles size={14} />
            </button>
            {designNote && (
              <p className="inline-note" role="status">
                {designNote}
              </p>
            )}
            <div className="design-heading">
              <span>OR START WITH A LITTLE CLASSIC</span>
              {designSource === "ai" && (
                <span className="ai-badge">
                  <Sparkles size={10} /> AI designed
                </span>
              )}
            </div>
            <div className="style-grid">
              {(Object.keys(TEMPLATES) as BuildingKind[]).map((kind) => {
                const Icon = KIND_ICONS[kind];
                return (
                  <button
                    key={kind}
                    className={design.kind === kind ? "selected" : ""}
                    onClick={() => chooseKind(kind)}
                    disabled={Boolean(busy)}
                    aria-pressed={design.kind === kind}
                  >
                    <Icon size={21} />
                    <span>{KIND_LABELS[kind]}</span>
                  </button>
                );
              })}
            </div>
            <div className="palette-row">
              <span>A splash of color</span>
              <div>
                {PALETTE.map((color) => (
                  <button
                    key={color}
                    aria-label={`Use ${color} color`}
                    aria-pressed={design.color === color}
                    className={`swatch ${design.color === color ? "selected" : ""}`}
                    style={{ background: color }}
                    onClick={() => setDesign((d) => ({ ...d, color }))}
                    disabled={Boolean(busy)}
                  >
                    {design.color === color && <Check size={12} />}
                  </button>
                ))}
              </div>
            </div>
            <div className="fields-two">
              <div>
                <label className="field-label" htmlFor="building-name">
                  Name your place
                </label>
                <input
                  id="building-name"
                  maxLength={60}
                  value={buildingName}
                  onChange={(e) => setBuildingName(e.target.value)}
                  disabled={Boolean(busy)}
                  placeholder="The Daydream Café"
                />
              </div>
              <div>
                <label className="field-label" htmlFor="nickname">
                  Your name
                </label>
                <input
                  id="nickname"
                  maxLength={40}
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  disabled={Boolean(busy)}
                  placeholder="Hello, neighbor"
                  autoComplete="nickname"
                />
              </div>
            </div>
            <div className="plot-choice">
              <MapPin size={17} />
              <div>
                <strong>
                  {selectedPlot === null
                    ? "Find your little corner"
                    : `Plot ${String(selectedPlot + 1).padStart(2, "0")}, Daydream District`}
                </strong>
                <small>
                  {editing
                    ? "Your own little corner of the city."
                    : "Click another empty plot to change your spot."}
                </small>
              </div>
              <span className="plot-dot" />
            </div>
            {formError && (
              <p className="form-error" role="alert">
                {formError}
              </p>
            )}
            <button
              className="button primary full-width build-submit"
              onClick={saveBuilding}
              disabled={
                Boolean(busy) ||
                isPreview ||
                (!editing && selectedPlot === null)
              }
            >
              {busy === "build" ? (
                <LoaderCircle size={18} className="spin" />
              ) : (
                <Hammer size={17} />
              )}
              {busy === "build"
                ? "A little construction magic…"
                : editing
                  ? "Save my new look"
                  : "Let’s build it"}
              <ArrowRight size={17} />
            </button>
            <p className="builder-footnote">
              One little place per visitor. Yours to keep and remix.
            </p>
          </aside>
        )}

        {panel === "inspect" && selectedBuilding && (
          <aside className="inspect-panel panel">
            <div className="panel-heading">
              <button className="text-button" onClick={closePanel}>
                <ArrowLeft size={14} /> Back to the city
              </button>
              <span className="building-tag">
                {selectedBuilding.is_demo
                  ? "STARTER NEIGHBORHOOD"
                  : "A NEIGHBOR’S CREATION"}
              </span>
            </div>
            <div
              className="building-swatch"
              style={
                {
                  "--building-color": selectedBuilding.design.color,
                } as React.CSSProperties
              }
            >
              <Building2 size={52} strokeWidth={1.2} />
              <span className="swatch-spark">✳</span>
              <span className="building-number">
                {String(selectedBuilding.plot + 1).padStart(2, "0")}
              </span>
            </div>
            <h2>{selectedBuilding.name}</h2>
            <p className="building-byline">
              A little place by <strong>{selectedBuilding.creator_name}</strong>
              {selectedBuilding.owner_id &&
                city.onlineOwnerIds.has(selectedBuilding.owner_id) && (
                  <span className="online-dot" title="Owner is online" />
                )}
            </p>
            <div className="prompt-quote">
              <span>IT STARTED WITH A DAYDREAM</span>
              <p>“{selectedBuilding.prompt}”</p>
            </div>
            <div className="building-facts">
              <span>
                <MapPin size={14} /> Plot{" "}
                {String(selectedBuilding.plot + 1).padStart(2, "0")}
              </span>
              <span>
                <Building2 size={14} /> {selectedBuilding.design.floors}{" "}
                {selectedBuilding.design.floors === 1 ? "floor" : "floors"}
              </span>
              <span>
                <Leaf size={14} /> {KIND_LABELS[selectedBuilding.design.kind]}
              </span>
            </div>
            {selectedBuilding.owner_id === city.user?.id ? (
              <>
                <button
                  className="button primary full-width"
                  onClick={() => openBuilder()}
                >
                  <WandSparkles size={17} /> Remix my little place{" "}
                  <ArrowRight size={16} />
                </button>
                <button
                  className="text-button delete-button"
                  onClick={deleteBuilding}
                  disabled={Boolean(busy)}
                >
                  {busy === "delete" ? (
                    <LoaderCircle size={14} className="spin" />
                  ) : (
                    <Trash2 size={14} />
                  )}
                  {confirmDelete
                    ? "Yes, remove my building"
                    : "Make room for a fresh start"}
                </button>
                {confirmDelete && (
                  <button
                    className="text-button"
                    onClick={() => setConfirmDelete(false)}
                  >
                    Keep my building
                  </button>
                )}
                <p className="ownership-note">
                  Your visitor pass lives in this browser. Keep its site data to
                  edit your building later.
                </p>
              </>
            ) : (
              <button
                className="button primary full-width"
                onClick={() => openBuilder()}
              >
                <Plus size={17} />{" "}
                {city.myBuilding
                  ? "Visit my little place"
                  : "Build something of your own"}{" "}
                <ArrowRight size={16} />
              </button>
            )}
            {formError && (
              <p className="form-error" role="alert">
                {formError}
              </p>
            )}
          </aside>
        )}

        <div className="district-label">
          <span className="district-cross">+</span>
          <div>
            <span>WELCOME TO</span>
            <strong>Daydream District</strong>
          </div>
          <span className="district-coordinates">01 / 01</span>
        </div>
        <div className="world-controls">
          <button
            className="icon-button"
            aria-label={daylight ? "Switch to evening" : "Switch to daylight"}
            onClick={() => setDaylight((d) => !d)}
          >
            {daylight ? <Moon size={18} /> : <Sun size={18} />}
          </button>
          <span />
          <button
            className="icon-button"
            aria-label="Reset city view"
            onClick={() => setResetKey((n) => n + 1)}
          >
            <RotateCcw size={17} />
          </button>
          <span />
          <button
            className="icon-button"
            aria-label="How to explore the city"
            onClick={() => setShowHelp(true)}
          >
            <CircleHelp size={18} />
          </button>
        </div>
        <div className="map-hint">
          <MousePointer2 size={13} />
          <span>
            Drag to explore <i>·</i> Scroll to zoom <i>·</i> Click a little
            place
          </span>
        </div>

        {city.error && (
          <div className="connection-banner" role="status">
            <span>
              You’re exploring a preview. The live city is reconnecting.
            </span>
            <button
              onClick={() => {
                void city.refresh();
              }}
            >
              Try again <RotateCcw size={12} />
            </button>
          </div>
        )}
        <div className="bottom-bar">
          <div className="city-stats">
            <div>
              <span className="stat-icon orange">
                <Building2 size={18} />
              </span>
              <span>
                <strong>{buildings.length}</strong>
                <small>little places</small>
              </span>
            </div>
            <span className="stat-divider" />
            <div>
              <span className="stat-icon green">
                <Users size={18} />
              </span>
              <span>
                <strong>{city.visitors}</strong>
                <small>here right now</small>
              </span>
            </div>
            <span className="stat-divider" />
            <div>
              <span className="stat-icon blue">
                <MapPin size={18} />
              </span>
              <span>
                <strong>{freePlots.length}</strong>
                <small>open corners</small>
              </span>
            </div>
          </div>
          <div className="activity-strip">
            <span className="activity-indicator" />
            <div>
              <span className="activity-label">THE NEIGHBORHOOD NOTE</span>
              <p>
                {city.events[0] ? (
                  <>
                    <strong>{city.events[0].creator}</strong> just built{" "}
                    {city.events[0].name}.
                  </>
                ) : (
                  <>
                    Eight little places to start.{" "}
                    <strong>The next story is yours.</strong>
                  </>
                )}
              </p>
            </div>
            <Heart size={17} />
          </div>
        </div>
      </main>
      <section
        className="neighborhood-list"
        aria-label="Explore neighborhood buildings"
      >
        <div className="neighborhood-heading">
          <div>
            <span className="section-kicker">MEET THE NEIGHBORHOOD</span>
            <h2>
              Every little place <em>has a story.</em>
            </h2>
          </div>
          <span>
            {buildings.length} places & counting <ArrowDown size={15} />
          </span>
        </div>
        <div className="building-cards">
          {buildings.map((b) => (
            <button
              className="building-card"
              key={b.id}
              onClick={() => {
                selectBuilding(b);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            >
              <div
                className="card-art"
                style={
                  {
                    "--card-color": b.design.color,
                    "--roof-color": b.design.roofColor,
                  } as React.CSSProperties
                }
              >
                <div className={`mini-house ${b.design.kind}`}>
                  <i />
                  <span />
                  <b />
                  <em />
                </div>
                <small>{String(b.plot + 1).padStart(2, "0")}</small>
              </div>
              <div className="card-copy">
                <h3>{b.name}</h3>
                <span>
                  By {b.creator_name}
                  {b.is_demo ? " · Starter place" : ""}
                </span>
                <ArrowRight size={16} />
              </div>
            </button>
          ))}
        </div>
      </section>
      <footer className="footer">
        <span>Made of daydreams. Built together.</span>
        <a href="https://supabase.com" target="_blank" rel="noreferrer">
          <Zap size={15} fill="currentColor" /> Powered by{" "}
          <strong>Supabase</strong>
        </a>
        <button onClick={shareCity}>
          <Copy size={13} /> Invite a neighbor
        </button>
      </footer>
      {showHelp && <HowItWorks onClose={() => setShowHelp(false)} />}
      {toast && (
        <div className="toast" role="status">
          <span>
            <Check size={15} />
          </span>
          {toast}
          <button
            aria-label="Dismiss notification"
            onClick={() => setToast("")}
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
