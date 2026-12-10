import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { createInstances, Html, OrbitControls, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { Building, BuildingDesign } from '../lib/types';

type CitySceneProps = {
  buildings: Building[];
  selectedPlot: number | null;
  selectedBuildingId: string | null;
  onlineOwnerIds: Set<string>;
  onPlotSelect: (plot: number) => void;
  onBuildingSelect: (building: Building) => void;
  previewDesign: BuildingDesign | null;
  daylight: boolean;
  resetKey: number;
};

type Vec3 = [number, number, number];

// All small architectural details share two GPU draw calls, even in a full city.
const [SolidBoxes, SolidBox] = createInstances();
const [GlowingBoxes, GlowingBox] = createInstances();

const palette = {
  lawn: '#b6d8a2',
  leaf: '#78ab6b',
  darkLeaf: '#568a66',
  pavement: '#e8e3d4',
  road: '#a3b2b9',
  ink: '#364c5a',
};

function plotPosition(plot: number): Vec3 {
  const column = plot % 6;
  const row = Math.floor(plot / 6);
  return [(column - 2.5) * 3.25 + (column < 3 ? -0.65 : 0.65), 0, (row - 2.5) * 3.25 + (row < 3 ? -0.65 : 0.65)];
}

function Box({ position = [0, 0, 0], size, color, rotation, emissive, opacity = 1 }: {
  position?: Vec3;
  size: Vec3;
  color: string;
  rotation?: Vec3;
  emissive?: string;
  opacity?: number;
}) {
  if (opacity === 1) {
    const Instance = emissive ? GlowingBox : SolidBox;
    return <Instance position={position} rotation={rotation} scale={size} color={color} raycast={() => null} />;
  }
  return <mesh position={position} rotation={rotation} castShadow receiveShadow>
    <boxGeometry args={size} />
    <meshStandardMaterial color={color} roughness={0.8} emissive={emissive ?? '#000000'} emissiveIntensity={emissive ? 0.55 : 0} transparent={opacity < 1} opacity={opacity} />
  </mesh>;
}

function Tree({ position, scale = 1, variant = 0 }: { position: Vec3; scale?: number; variant?: number }) {
  return <group position={position} scale={scale}>
    <mesh position={[0, 0.4, 0]} castShadow>
      <cylinderGeometry args={[0.065, 0.095, 0.8, 6]} />
      <meshStandardMaterial color="#a58162" />
    </mesh>
    {variant % 3 === 1 ? <group>
      <mesh position={[0, 1.03, 0]} castShadow><coneGeometry args={[0.47, 1.12, 7]} /><meshStandardMaterial color={palette.darkLeaf} flatShading /></mesh>
      <mesh position={[0, 1.43, 0]} castShadow><coneGeometry args={[0.34, 0.9, 7]} /><meshStandardMaterial color="#77a87d" flatShading /></mesh>
    </group> : <group>
      <mesh position={[0, 1.05, 0]} scale={[0.9, 1.06, 0.9]} castShadow><icosahedronGeometry args={[0.65, 1]} /><meshStandardMaterial color={variant % 3 === 2 ? '#b0c879' : palette.leaf} flatShading /></mesh>
      <mesh position={[0.29, 0.94, 0.08]} castShadow><icosahedronGeometry args={[0.35, 0]} /><meshStandardMaterial color="#8db579" flatShading /></mesh>
    </group>}
  </group>;
}

function FlowerBed({ position, color = '#f5b7ae' }: { position: Vec3; color?: string }) {
  return <group position={position}>
    <Box position={[0, 0.08, 0]} size={[0.58, 0.15, 0.32]} color="#e5bc8d" />
    <Box position={[0, 0.17, 0]} size={[0.52, 0.08, 0.27]} color="#77a178" />
    {[-0.18, 0, 0.18].map((x, i) => <mesh key={x} position={[x, 0.24 + i % 2 * 0.025, 0]} castShadow>
      <icosahedronGeometry args={[0.085, 0]} /><meshStandardMaterial color={i === 1 ? '#fff0b3' : color} />
    </mesh>)}
  </group>;
}

function Bench({ position, rotation = 0 }: { position: Vec3; rotation?: number }) {
  return <group position={position} rotation={[0, rotation, 0]}>
    <Box position={[0, 0.28, 0]} size={[0.75, 0.08, 0.3]} color="#c28f63" />
    <Box position={[0, 0.49, -0.11]} size={[0.75, 0.18, 0.06]} color="#d5a574" />
    {[-0.26, 0.26].map(x => <Box key={x} position={[x, 0.16, 0]} size={[0.06, 0.25, 0.22]} color="#697c7c" />)}
  </group>;
}

function Lamp({ position, night }: { position: Vec3; night: boolean }) {
  return <group position={position}>
    <mesh position={[0, 0.64, 0]} castShadow><cylinderGeometry args={[0.035, 0.055, 1.28, 7]} /><meshStandardMaterial color="#6e8588" /></mesh>
    <Box position={[0.12, 1.29, 0]} size={[0.32, 0.065, 0.18]} color="#637f7c" />
    <Box position={[0.19, 1.25, 0]} size={[0.16, 0.025, 0.13]} color="#fff2b9" emissive={night ? '#ffdb83' : undefined} />
    <Box position={[0, 0.08, 0]} size={[0.15, 0.15, 0.15]} color="#889796" />
  </group>;
}

function Roof({ width, depth, color, kind, height }: { width: number; depth: number; color: string; kind: BuildingDesign['roof']; height: number }) {
  const geometry = useMemo(() => {
    const w = width / 2;
    const d = depth / 2;
    const h = 0.59;
    const points = [
      -w, 0, d, w, 0, d, 0, h, d,
      w, 0, -d, -w, 0, -d, 0, h, -d,
      -w, 0, -d, -w, 0, d, 0, h, d,
      -w, 0, -d, 0, h, d, 0, h, -d,
      0, h, -d, 0, h, d, w, 0, d,
      0, h, -d, w, 0, d, w, 0, -d,
    ];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    g.computeVertexNormals();
    return g;
  }, [width, depth]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  if (kind === 'dome') return <group position={[0, height, 0]}>
    <Box size={[width, 0.13, depth]} color={color} />
    <mesh position={[0, 0.06, 0]} scale={[width * 0.53, 0.7, depth * 0.53]} castShadow><sphereGeometry args={[1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2]} /><meshStandardMaterial color={color} roughness={0.65} /></mesh>
    <mesh position={[0, 0.82, 0]} castShadow><sphereGeometry args={[0.08, 8, 8]} /><meshStandardMaterial color="#eaca84" metalness={0.25} roughness={0.4} /></mesh>
  </group>;
  if (kind === 'flat') return <group position={[0, height, 0]}>
    <Box size={[width, 0.16, depth]} color={color} />
    <Box position={[0, 0.1, 0]} size={[width - 0.17, 0.07, depth - 0.17]} color="#e9e4d5" />
    {[-1, 1].map(sign => <Box key={sign} position={[sign * (width / 2 - 0.06), 0.15, 0]} size={[0.1, 0.21, depth]} color={color} />)}
    {[-1, 1].map(sign => <Box key={sign} position={[0, 0.15, sign * (depth / 2 - 0.06)]} size={[width, 0.21, 0.1]} color={color} />)}
  </group>;
  return <group position={[0, height, 0]}>
    <Box size={[width, 0.1, depth]} color={color} />
    <mesh geometry={geometry} castShadow receiveShadow><meshStandardMaterial color={color} roughness={0.8} side={THREE.DoubleSide} /></mesh>
    <Box position={[0, 0.59, 0]} size={[0.08, 0.07, depth + 0.035]} color={color} />
  </group>;
}

function BuildingModel({ design, online, night, preview = false }: { design: BuildingDesign; online: boolean; night: boolean; preview?: boolean }) {
  const floors = Math.min(5, Math.max(1, design.floors));
  const tower = design.kind === 'tower';
  const shop = design.kind === 'shop';
  const pavilion = design.kind === 'pavilion';
  const width = tower ? 1.42 : pavilion ? 1.9 : 1.72;
  const depth = tower ? 1.45 : 1.52;
  const floorHeight = tower ? 0.73 : 0.72;
  const height = floors * floorHeight + 0.27;
  const windows = online || night ? '#ffe2a3' : '#799faa';
  const glow = (online || night) && !preview ? '#f8c57b' : undefined;
  return <group>
    <Box position={[0, 0.09, 0]} size={[width + 0.15, 0.18, depth + 0.16]} color="#e9e2d3" />
    <RoundedBox args={[width, height, depth]} position={[0, height / 2 + 0.12, 0]} radius={0.035} smoothness={1} castShadow receiveShadow>
      <meshStandardMaterial color={design.color} roughness={0.8} />
    </RoundedBox>
    <Box position={[0, 0.24, depth / 2 + 0.025]} size={[width + 0.06, 0.17, 0.07]} color={design.accentColor} />
    <Box position={[-width / 2 - 0.025, 0.24, 0]} size={[0.07, 0.17, depth]} color={design.accentColor} />
    {Array.from({ length: floors }, (_, floor) => <group key={floor}>
      {[-1, 1].map((side, index) => <group key={side}>
        <Box position={[side * width * 0.29, 0.61 + floor * floorHeight, depth / 2 + 0.025]} size={[0.36, 0.41, 0.055]} color="#fff4df" />
        <Box position={[side * width * 0.29, 0.62 + floor * floorHeight, depth / 2 + 0.058]} size={[0.27, 0.31, 0.025]} color={windows} emissive={glow} />
        <Box position={[side * width * 0.29, 0.62 + floor * floorHeight, depth / 2 + 0.076]} size={[0.027, 0.32, 0.018]} color="#f5e9d3" />
        <Box position={[side * width * 0.29, 0.405 + floor * floorHeight, depth / 2 + 0.09]} size={[0.43, 0.055, 0.16]} color={design.accentColor} />
        <Box position={[-width / 2 - 0.025, 0.61 + floor * floorHeight, side * depth * 0.27]} size={[0.055, 0.4, 0.34]} color="#fff4df" />
        <Box position={[-width / 2 - 0.06, 0.62 + floor * floorHeight, side * depth * 0.27]} size={[0.025, 0.3, 0.25]} color={windows} emissive={index === 0 ? glow : undefined} />
        <Box position={[width / 2 + 0.025, 0.61 + floor * floorHeight, side * depth * 0.27]} size={[0.055, 0.4, 0.34]} color="#fff4df" />
        <Box position={[width / 2 + 0.06, 0.62 + floor * floorHeight, side * depth * 0.27]} size={[0.025, 0.3, 0.25]} color={windows} emissive={index === 1 ? glow : undefined} />
      </group>)}
      {floor > 0 && <Box position={[0, 0.19 + floor * floorHeight, 0]} size={[width + 0.06, 0.08, depth + 0.06]} color={design.accentColor} />}
    </group>)}
    <Box position={[0, 0.4, depth / 2 + 0.04]} size={[0.3, 0.58, 0.07]} color={design.roofColor} />
    <Box position={[0, 0.49, depth / 2 + 0.082]} size={[0.2, 0.27, 0.025]} color={windows} emissive={glow} />
    <mesh position={[0.095, 0.34, depth / 2 + 0.11]}><sphereGeometry args={[0.025, 6, 6]} /><meshStandardMaterial color="#f2d392" /></mesh>
    <Box position={[0, 0.09, depth / 2 + 0.18]} size={[0.55, 0.13, 0.33]} color="#dedbcb" />
    <Roof width={width + 0.22} depth={depth + 0.22} height={height + 0.16} color={design.roofColor} kind={design.roof} />
    {shop && <group position={[0, 0.91, depth / 2 + 0.24]} rotation={[0.13, 0, 0]}>
      {Array.from({ length: 9 }, (_, index) => <Box key={index} position={[(index - 4) * 0.2, 0, 0]} size={[0.2, 0.075, 0.58]} color={index % 2 ? '#fff5e0' : design.accentColor} />)}
      {Array.from({ length: 9 }, (_, index) => <Box key={index} position={[(index - 4) * 0.2, -0.095, 0.26]} size={[0.2, 0.16, 0.05]} color={index % 2 ? '#fff5e0' : design.accentColor} />)}
    </group>}
    {pavilion && [-1, 1].map(side => <Box key={side} position={[side * (width / 2 - 0.09), height / 2 + 0.1, depth / 2 + 0.16]} size={[0.12, height, 0.12]} color="#f7edda" />)}
    {design.decoration === 'chimney' && <group position={[-width * 0.27, height + (design.roof === 'pitched' ? 0.49 : 0.2), -0.25]}>
      <Box size={[0.25, 0.66, 0.28]} color={design.accentColor} />
      <Box position={[0, 0.35, 0]} size={[0.32, 0.09, 0.35]} color={design.roofColor} />
    </group>}
    {design.decoration === 'solar' && <group position={[0, height + (design.roof === 'pitched' ? 0.59 : 0.38), 0]} rotation={[-0.12, 0, design.roof === 'pitched' ? -0.5 : 0]}>
      <Box size={[0.76, 0.05, 0.95]} color="#e0e7de" />
      {[-1, 1].map(x => [-1, 0, 1].map(z => <Box key={`${x}-${z}`} position={[x * 0.18, 0.037, z * 0.29]} size={[0.32, 0.025, 0.25]} color="#467e91" />))}
    </group>}
    {design.decoration === 'garden' && <>
      <Tree position={[1.02, 0.06, -0.8]} scale={0.55} variant={2} />
      <FlowerBed position={[-0.91, 0.03, 1.05]} color={design.accentColor} />
      <FlowerBed position={[0.89, 0.03, 1.05]} />
      {design.roof === 'flat' && <FlowerBed position={[-0.35, height + 0.3, -0.3]} color={design.accentColor} />}
    </>}
    {!tower && <Box position={[1.02, 0.24, 0.2]} size={[0.19, 0.42, 0.14]} color={design.accentColor} />}
  </group>;
}

function SelectionRing({ selected, hovered, occupied, reducedMotion }: { selected: boolean; hovered: boolean; occupied: boolean; reducedMotion: boolean }) {
  const ring = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (ring.current) ring.current.position.y = 0.085 + (selected && !reducedMotion ? Math.sin(clock.elapsedTime * 2) * 0.018 : 0);
  });
  return <group ref={ring} position={[0, 0.085, 0]}>
    {[-1, 1].flatMap(side => [
      <Box key={`x-${side}`} position={[side * 1.36, 0, 0]} size={[0.055, 0.055, 2.76]} color={selected ? '#43896c' : occupied ? '#e5bc6b' : '#87af8c'} />,
      <Box key={`z-${side}`} position={[0, 0, side * 1.36]} size={[2.76, 0.055, 0.055]} color={selected ? '#43896c' : occupied ? '#e5bc6b' : '#87af8c'} />,
    ])}
    {selected && !occupied && <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
      <planeGeometry args={[2.68, 2.68]} /><meshStandardMaterial color="#80b990" transparent opacity={hovered ? 0.2 : 0.1} depthWrite={false} />
    </mesh>}
  </group>;
}

function CityLot({ plot, building, selected, selectedBuilding, online, onPlotSelect, onBuildingSelect, previewDesign, daylight, reducedMotion }: {
  plot: number;
  building?: Building;
  selected: boolean;
  selectedBuilding: boolean;
  online: boolean;
  onPlotSelect: CitySceneProps['onPlotSelect'];
  onBuildingSelect: CitySceneProps['onBuildingSelect'];
  previewDesign: BuildingDesign | null;
  daylight: boolean;
  reducedMotion: boolean;
}) {
  const [hovered, setHovered] = useState(false);
  const buildingGroup = useRef<THREE.Group>(null);
  const preview = !building && selected ? previewDesign : null;
  const design = building?.design ?? preview;
  const rise = useRef(reducedMotion ? 1 : 0.01);
  useEffect(() => { rise.current = reducedMotion ? 1 : 0.01; }, [building?.id, reducedMotion]);
  useEffect(() => () => { document.body.style.cursor = ''; }, []);
  useFrame((_, delta) => {
    if (!buildingGroup.current) return;
    rise.current = THREE.MathUtils.damp(rise.current, 1, 7, delta);
    buildingGroup.current.scale.y = rise.current;
  });
  const handleHover = (event: ThreeEvent<PointerEvent>, value: boolean) => {
    event.stopPropagation();
    setHovered(value);
    document.body.style.cursor = value ? 'pointer' : '';
  };
  return <group position={plotPosition(plot)}
    onPointerOver={e => handleHover(e, true)}
    onPointerOut={e => handleHover(e, false)}
    onClick={e => { e.stopPropagation(); if (e.delta > 5) return; building ? onBuildingSelect(building) : onPlotSelect(plot); }}>
    <RoundedBox args={[2.88, 0.13, 2.88]} radius={0.065} smoothness={1} position={[0, 0, 0]} receiveShadow>
      <meshStandardMaterial color={building || preview ? '#e8e4d6' : selected ? '#acd09e' : hovered ? '#b3d2a2' : palette.lawn} roughness={0.95} />
    </RoundedBox>
    {!design && <>
      {[-1, 1].map(side => <group key={side}>
        <Box position={[side * 1.15, 0.078, -1.15]} size={[0.28, 0.025, 0.045]} color="#e5ebd3" />
        <Box position={[side * 1.15, 0.078, 1.15]} size={[0.28, 0.025, 0.045]} color="#e5ebd3" />
        <Box position={[-1.15, 0.078, side * 1.15]} size={[0.045, 0.025, 0.28]} color="#e5ebd3" />
        <Box position={[1.15, 0.078, side * 1.15]} size={[0.045, 0.025, 0.28]} color="#e5ebd3" />
      </group>)}
      <group position={[0, hovered || selected ? 0.15 : 0.08, 0]}>
        <Box size={[0.38, 0.035, 0.075]} color={selected ? '#458269' : hovered ? '#629770' : '#8eb784'} />
        <Box size={[0.075, 0.035, 0.38]} color={selected ? '#458269' : hovered ? '#629770' : '#8eb784'} />
      </group>
      {plot % 5 === 0 && <mesh position={[0.89, 0.1, -0.93]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[0.18, 8]} /><meshStandardMaterial color="#a5c996" /></mesh>}
    </>}
    {design && <group ref={buildingGroup} position={[0, 0.075, -0.08]}>
      <BuildingModel design={design} online={online} night={!daylight} preview={Boolean(preview)} />
    </group>}
    {(selected || selectedBuilding || hovered) && <SelectionRing selected={selected || selectedBuilding} hovered={hovered} occupied={Boolean(building)} reducedMotion={reducedMotion} />}
    {hovered && <Html position={[0, design ? Math.min(5, Math.max(1, design.floors)) * 0.74 + 1.25 : 0.65, 0]} center style={{ pointerEvents: 'none', whiteSpace: 'nowrap' }}>
      <div style={{ background: '#fffdf6', border: '1px solid #e8e5d9', borderRadius: 10, boxShadow: '0 5px 15px #304b3d1c', padding: '8px 12px', fontFamily: 'inherit', color: '#304439', fontSize: 11, textAlign: 'center' }}>
        <strong style={{ display: 'block', fontSize: 12, fontWeight: 650 }}>{building ? building.name : `Make this lot yours`}</strong>
        <span style={{ display: 'block', marginTop: 3, fontSize: 10, color: '#839085' }}>{building ? `${online ? '● ' : ''}${building.creator_name}` : `Plot ${String(plot + 1).padStart(2, '0')} · click to create`}</span>
      </div>
    </Html>}
    {online && building && <mesh position={[1.1, 0.16, 1.09]}>
      <sphereGeometry args={[0.08, 10, 8]} /><meshStandardMaterial color="#71ae83" emissive="#71ae83" emissiveIntensity={0.35} />
    </mesh>}
  </group>;
}

function Car({ color, offset, axis, reducedMotion }: { color: string; offset: number; axis: 'x' | 'z'; reducedMotion: boolean }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const progress = reducedMotion ? offset : ((clock.elapsedTime * 0.42 + offset + 11.5) % 23) - 11.5;
    if (axis === 'x') ref.current.position.x = progress;
    else ref.current.position.z = progress;
  });
  return <group ref={ref} position={axis === 'x' ? [offset, 0.12, -0.42] : [0.42, 0.12, offset]} rotation={[0, axis === 'x' ? Math.PI / 2 : 0, 0]}>
    <RoundedBox args={[0.45, 0.24, 0.8]} radius={0.065} smoothness={2} position={[0, 0.16, 0]} castShadow><meshStandardMaterial color={color} roughness={0.6} /></RoundedBox>
    <RoundedBox args={[0.37, 0.23, 0.43]} radius={0.055} smoothness={2} position={[0, 0.34, -0.04]} castShadow><meshStandardMaterial color={color} /></RoundedBox>
    <Box position={[0, 0.36, 0.18]} size={[0.29, 0.14, 0.02]} color="#9ec1c6" />
    <Box position={[-0.192, 0.36, -0.04]} size={[0.015, 0.13, 0.32]} color="#b4d4d2" />
    <Box position={[0.192, 0.36, -0.04]} size={[0.015, 0.13, 0.32]} color="#b4d4d2" />
    {[-1, 1].flatMap(side => [-1, 1].map(end => <mesh key={`${side}-${end}`} position={[side * 0.23, 0.12, end * 0.25]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.1, 0.1, 0.055, 10]} /><meshStandardMaterial color="#59635f" /></mesh>))}
    {[-1, 1].map(side => <Box key={side} position={[side * 0.14, 0.18, 0.408]} size={[0.09, 0.07, 0.015]} color="#fff4be" />)}
  </group>;
}

function IslandSlab({ size, radius, position, color }: { size: Vec3; radius: number; position: Vec3; color: string }) {
  const [width, height, depth] = size;
  const geometry = useMemo(() => {
    const x = width / 2;
    const z = depth / 2;
    const r = radius;
    const shape = new THREE.Shape();
    shape.moveTo(-x + r, -z);
    shape.lineTo(x - r, -z);
    shape.quadraticCurveTo(x, -z, x, -z + r);
    shape.lineTo(x, z - r);
    shape.quadraticCurveTo(x, z, x - r, z);
    shape.lineTo(-x + r, z);
    shape.quadraticCurveTo(-x, z, -x, z - r);
    shape.lineTo(-x, -z + r);
    shape.quadraticCurveTo(-x, -z, -x + r, -z);
    const bevel = Math.min(0.06, height * 0.2);
    const extrusion = height - bevel * 2;
    const result = new THREE.ExtrudeGeometry(shape, { depth: extrusion, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 8, steps: 1 });
    result.translate(0, 0, -extrusion / 2);
    result.rotateX(-Math.PI / 2);
    return result;
  }, [width, height, depth, radius]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh geometry={geometry} position={position} castShadow receiveShadow><meshStandardMaterial color={color} roughness={0.95} /></mesh>;
}

function Island({ daylight, reducedMotion }: { daylight: boolean; reducedMotion: boolean }) {
  const perimeterTrees: [number, number, number][] = [
    [-10.5, -8.5, 1], [-10.55, -4.3, 0], [-10.5, 3.3, 2], [-10.5, 8.7, 0],
    [10.5, -8.8, 0], [10.5, -3.8, 1], [10.5, 4.5, 2], [10.5, 8.8, 1],
    [-7, -10.5, 2], [-3.7, -10.5, 0], [4.8, -10.5, 0], [8.5, -10.5, 1],
    [-8.4, 10.5, 0], [-4.7, 10.5, 1], [4.8, 10.5, 2], [8.6, 10.5, 0],
  ];
  return <group>
    <IslandSlab size={[23.5, 0.7, 23.5]} position={[0, -0.61, 0]} radius={0.7} color="#c9b995" />
    <IslandSlab size={[23.65, 0.27, 23.65]} position={[0, -0.17, 0]} radius={0.65} color="#a8c894" />
    <IslandSlab size={[21.05, 0.07, 21.05]} position={[0, -0.01, 0]} radius={0.25} color={palette.pavement} />
    <Box position={[0, 0.035, 0]} size={[1.72, 0.025, 23.6]} color={palette.road} />
    <Box position={[0, 0.035, 0]} size={[23.6, 0.026, 1.72]} color={palette.road} />
    {Array.from({ length: 13 }, (_, i) => (i - 6) * 1.75).filter(value => Math.abs(value) > 2).map(value => <group key={value}>
      <Box position={[value, 0.054, 0]} size={[0.63, 0.012, 0.035]} color="#e2e9df" />
      <Box position={[0, 0.054, value]} size={[0.035, 0.012, 0.63]} color="#e2e9df" />
    </group>)}
    {[-1, 1].map(side => <group key={side}>
      {[-0.6, -0.3, 0, 0.3, 0.6].map(value => <group key={value}>
        <Box position={[side * 1.5, 0.06, value]} size={[0.55, 0.018, 0.15]} color="#f7f2df" />
        <Box position={[value, 0.06, side * 1.5]} size={[0.15, 0.018, 0.55]} color="#f7f2df" />
      </group>)}
      <Box position={[side * 0.94, 0.055, 6.1]} size={[0.065, 0.075, 8.6]} color="#e3dccb" />
      <Box position={[side * 0.94, 0.055, -6.1]} size={[0.065, 0.075, 8.6]} color="#e3dccb" />
      <Box position={[6.1, 0.055, side * 0.94]} size={[8.6, 0.075, 0.065]} color="#e3dccb" />
      <Box position={[-6.1, 0.055, side * 0.94]} size={[8.6, 0.075, 0.065]} color="#e3dccb" />
    </group>)}
    {perimeterTrees.map(([x, z, variant], index) => <Tree key={index} position={[x, -0.02, z]} scale={0.8 + index % 3 * 0.1} variant={variant} />)}
    {[-1, 1].flatMap(side => [-6.4, 6.4].map(value => <group key={`${side}-${value}`}>
      <Lamp position={[side * 1.1, 0.02, value]} night={!daylight} />
      <Lamp position={[value, 0.02, side * 1.1]} night={!daylight} />
    </group>))}
    <Bench position={[-10.65, 0, 0]} rotation={Math.PI / 2} />
    <Bench position={[10.65, 0, 1.8]} rotation={-Math.PI / 2} />
    <Bench position={[1.7, 0, 10.65]} rotation={Math.PI} />
    <FlowerBed position={[-1.7, 0, 10.65]} />
    <FlowerBed position={[10.65, 0, -1.7]} color="#eac372" />
    <Car color="#e6b66f" offset={-6.7} axis="x" reducedMotion={reducedMotion} />
    <Car color="#f0e5cf" offset={5} axis="z" reducedMotion={reducedMotion} />
  </group>;
}

function CameraControls({ resetKey }: { resetKey: number }) {
  const controls = useRef<OrbitControlsImpl>(null);
  const { camera, size } = useThree();
  useEffect(() => {
    if (!(camera instanceof THREE.OrthographicCamera)) return;
    camera.position.set(26, 24, 30);
    camera.zoom = Math.min(size.width / 32, size.height / 25);
    camera.lookAt(0, 0.6, 0);
    camera.updateProjectionMatrix();
    if (controls.current) {
      controls.current.target.set(0, 0.6, 0);
      controls.current.update();
      controls.current.saveState();
    }
  }, [camera, size.width, size.height, resetKey]);
  return <OrbitControls ref={controls} makeDefault enablePan={false} enableDamping dampingFactor={0.07} minPolarAngle={0.45} maxPolarAngle={1.15} minZoom={10} maxZoom={65} rotateSpeed={0.65} zoomSpeed={0.8} target={[0, 0.6, 0]} />;
}

function World(props: CitySceneProps & { reducedMotion: boolean }) {
  const buildingsByPlot = useMemo(() => new Map(props.buildings.map(building => [building.plot, building])), [props.buildings]);
  return <>
    <ambientLight intensity={props.daylight ? 1.5 : 0.7} color={props.daylight ? '#fff5df' : '#a5bfde'} />
    <hemisphereLight args={['#fff8ea', '#8eab89', props.daylight ? 1.2 : 0.45]} />
    <directionalLight position={[-14, 24, 12]} intensity={props.daylight ? 3.2 : 1.2} color={props.daylight ? '#fff3d9' : '#a3c3ed'} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-20} shadow-camera-right={20} shadow-camera-top={20} shadow-camera-bottom={-20} shadow-camera-near={1} shadow-camera-far={70} shadow-bias={-0.00015} shadow-normalBias={0.035} shadow-radius={3} />
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.06, 0]} receiveShadow><planeGeometry args={[200, 200]} /><shadowMaterial transparent opacity={props.daylight ? 0.13 : 0.22} /></mesh>
    <SolidBoxes limit={6000} castShadow receiveShadow frustumCulled={false}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial roughness={0.8} />
      <GlowingBoxes limit={2000} castShadow receiveShadow frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.75} emissive="#f8c57b" emissiveIntensity={0.55} />
        <Island daylight={props.daylight} reducedMotion={props.reducedMotion} />
        {Array.from({ length: 36 }, (_, plot) => {
          const building = buildingsByPlot.get(plot);
          return <CityLot key={plot} plot={plot} building={building} selected={props.selectedPlot === plot} selectedBuilding={Boolean(building && props.selectedBuildingId === building.id)} online={Boolean(building?.owner_id && props.onlineOwnerIds.has(building.owner_id))} onPlotSelect={props.onPlotSelect} onBuildingSelect={props.onBuildingSelect} previewDesign={props.previewDesign} daylight={props.daylight} reducedMotion={props.reducedMotion} />;
        })}
      </GlowingBoxes>
    </SolidBoxes>
    <CameraControls resetKey={props.resetKey} />
  </>;
}

export default function CityScene(props: CitySceneProps) {
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(query.matches);
    const update = () => setReducedMotion(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return <Canvas orthographic shadows dpr={[1, 1.5]} camera={{ position: [26, 24, 30], zoom: 25, near: 0.1, far: 200 }} gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }} style={{ width: '100%', height: '100%', touchAction: 'none' }}>
    <Suspense fallback={null}><World {...props} reducedMotion={reducedMotion} /></Suspense>
  </Canvas>;
}
