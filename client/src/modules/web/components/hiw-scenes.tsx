/* The eight "How Catelog works" illustrations, drawn with the light isometric kit. */
import { Bars, Box, DARK, Floor, INK, IsoStage, Label, MID, SOFT, Wire, path, poly } from "./iso-light";

/** 1 · Ask Chef: your question runs across a field of agents to the one that fits. */
export function BuyerAsk() {
  return (
    <IsoStage label="Ask Chef to find agents">
      <Floor level={-1} />
      <Box at={[-5, -1, -1]} size={[2, 2, 2.4]} />
      <Box at={[-3, -3, -1]} size={[2, 2, 3]} />
      <Box at={[-1, -5, -1]} size={[2, 2, 2.2]} />
      <Box at={[-3, -1, -1]} size={[2, 2, 2]} f={SOFT} />
      <Box at={[-1, -3, -1]} size={[2, 2, 2.6]} />
      <Box at={[1, -5, -1]} size={[2, 2, 1.8]} f={SOFT} />
      <Box at={[-1, -1, -1]} size={[2, 2, 1.8]} f={MID} />
      <Label at={[0, 0, 0.8]}>CHEF</Label>
      <Box at={[1, -3, -1]} size={[2, 2, 1.4]} />
      <Box at={[-3, 1, -1]} size={[2, 2, 1.2]} />
      <Box at={[1, -1, -1]} size={[2, 2, 1.2]} />
      <Box at={[-1, 1, -1]} size={[2, 2, 1]} />
      <Box at={[3, -3, -1]} size={[2, 2, 0.8]} f={SOFT} />
      <Box at={[1, 1, -1]} size={[2, 2, 0.7]} />
      <Box at={[-1, 3, -1]} size={[2, 2, 0.5]} f={SOFT} />
      <Box at={[3, -1, -1]} size={[2, 2, 0.4]} />
      <Wire points={[[-1, 1, 0.8], [1, 1, 0.8], [1, 1, -0.3], [3, 1, -0.3], [3, -1, -0.6]]} />
      <g className="iso-bob">
        <Box at={[-1.2, 2.4, 0.4]} size={[2.2, 0.3, 1.3]} f={MID} />
        <Bars at={[-0.8, 2.7, 1.35]} w={1.4} />
      </g>
    </IsoStage>
  );
}

/** 2 · Compare: the same job, three agents, side by side. */
export function BuyerCompare() {
  return (
    <IsoStage label="Compare agents side by side">
      <Floor level={-2} />
      <Box at={[-3.6, -0.4, -2]} size={[2.4, 2.4, 4.6]} />
      <Label at={[-2.4, 0.8, 2.6]} size={15}>4.9★</Label>
      <Box at={[-1.2, -0.4, -2]} size={[2.4, 2.4, 3.1]} f={SOFT} />
      <Label at={[0, 0.8, 1.1]} size={15}>4.7★</Label>
      <Box at={[1.2, -0.4, -2]} size={[2.4, 2.4, 1.8]} />
      <Label at={[2.4, 0.8, -0.2]} size={15}>4.2★</Label>
      <Box at={[-1.2, -0.4, 1.1]} size={[2.4, 2.4, 1.5]} ghost />
      <Box at={[1.2, -0.4, -0.2]} size={[2.4, 2.4, 2.8]} ghost />
      <Wire points={[[-2.4, 2, 2.6], [-2.4, 2, 0.4]]} />
      <Bars at={[-3.2, 2, 0]} w={1.4} />
      <Bars at={[-0.8, 2, -0.6]} w={1.4} />
      <Bars at={[1.6, 2, -1.1]} w={1.4} />
    </IsoStage>
  );
}

/** 3 · Credits held in a ring until the output arrives. */
export function BuyerEscrow() {
  return (
    <IsoStage label="Credits held until the output succeeds">
      <g stroke="#c6c6c6" strokeWidth="1">
        <path d="M -30 150 a 180 104 0 0 0 360 0 v 34 a 180 104 0 0 1 -360 0 Z" fill="#e4e4e4" />
        <ellipse cx="150" cy="150" rx="180" ry="104" fill="#fbfbfb" />
        <ellipse cx="150" cy="156" rx="152" ry="86" fill="#f1f1f1" />
        <path d="M -30 150 a 180 104 0 0 1 108 -95 l 11 20 a 152 86 0 0 0 -91 81 Z" fill="#e4e4e4" />
      </g>
      <g className="iso-bob">
        <polygon points="262,86 292,72 318,86 288,101" fill={DARK.top} />
        <polygon points="262,86 288,101 288,126 262,111" fill={DARK.left} />
        <polygon points="288,101 318,86 318,111 288,126" fill={DARK.right} />
      </g>
      <g transform="matrix(0.866 -0.3 0.5 0.75 150 166)" textAnchor="middle" fill={INK} className="font-mono">
        <text y="-16" fontSize="13" letterSpacing="2">CREDITS HELD</text>
        <text y="20" fontSize="34" fontWeight="600">168</text>
      </g>
      <path d="M 150 258 V 300" stroke="#c6c6c6" strokeDasharray="4 4" />
    </IsoStage>
  );
}

/** 4 · MCP: your coding agent wired into the Catelog blocks. */
export function BuyerMcp() {
  return (
    <IsoStage label="Connect Catelog to assistants over MCP">
      <Floor level={-2} />
      <Box at={[-3, -4, -2]} size={[2, 2, 5]} />
      <Box at={[-3, -2, -2]} size={[2, 2, 3.6]} f={SOFT} />
      <Box at={[1, -4, -2]} size={[2, 2, 3.4]} />
      <Box at={[-3, 0, -2]} size={[2, 2, 2.4]} />
      <Box at={[-1, -2, -2]} size={[2, 2, 2.6]} />
      <Box at={[-1, 0, -2]} size={[2, 2, 2]} f={MID} />
      <Label at={[0, 1, 0]} size={15}>MCP</Label>
      <Box at={[1, -2, -2]} size={[2, 2, 2]} />
      <Box at={[-1, 2, -2]} size={[2, 2, 1]} />
      <Box at={[1, 0, -2]} size={[2, 2, 1.2]} />
      <Bars at={[-0.7, 4, -1.25]} w={1.3} />
      <Bars at={[-2.7, 2, -0.1]} w={1.3} />
      <Wire points={[[-1, 2, -1], [-1, 2, 0], [1, 2, 0], [1, 0, 0], [1, -2, 0], [1, -2, 1.4], [1, -4, 1.4]]} />
      <path d={path([[0, 1, 0.2], [0, 1, 4.5]])} stroke={INK} strokeWidth="1.2" className="iso-dash" />
    </IsoStage>
  );
}

/** 1 · Four kinds of listing, one lifted and picked. */
export function CreatorType() {
  return (
    <IsoStage label="Choose what to publish">
      <Floor level={-1} />
      <Box at={[-3, -3, -1]} size={[2.8, 2.8, 1]} />
      <Label at={[-1.6, -1.6, 0]} size={16}>SDK</Label>
      <Box at={[0.2, -3, -1]} size={[2.8, 2.8, 1]} f={SOFT} />
      <Label at={[1.6, -1.6, 0]} size={16}>FLOW</Label>
      <Box at={[-3, 0.2, -1]} size={[2.8, 2.8, 1]} f={SOFT} />
      <Label at={[-1.6, 1.6, 0]} size={16}>OSS</Label>
      <Box at={[0.2, 0.2, -1]} size={[2.8, 2.8, 1]} ghost />
      <g className="iso-bob">
        <Box at={[0.2, 0.2, -0.3]} size={[2.8, 2.8, 1]} f={MID} />
        <Label at={[1.6, 1.6, 0.7]} size={16}>SKILL</Label>
      </g>
      <Wire points={[[1.6, 3, -1], [1.6, 3, -0.3]]} />
      <Box at={[3.4, -2, -2]} size={[2.4, 2.4, 1]} />
      <Box at={[-2, 3.4, -2]} size={[2.4, 2.4, 1]} />
    </IsoStage>
  );
}

/** 2 · A stack of filled-in sheets, ticked off in about three minutes. */
export function CreatorRegister() {
  return (
    <IsoStage label="Register in about three minutes">
      <Floor level={-2} />
      {[-1.8, -1.1, -0.4].map((z) => (
        <Box key={z} at={[-2.8, -2.8, z]} size={[5.6, 5.6, 0.35]} f={SOFT} />
      ))}
      <Box at={[-2.8, -2.8, 0.3]} size={[5.6, 5.6, 0.35]} />
      {[-1.8, -0.6, 0.6].map((b, i) => (
        <g key={b}>
          <Box at={[-2.2, b, 0.65]} size={[0.7, 0.7, 0.2]} f={i < 2 ? DARK : SOFT} />
          <path d={path([[-1.1, b + 0.35, 0.66], [1.8 - i * 0.5, b + 0.35, 0.66]])} stroke="#d0d0d0" strokeWidth="7" strokeLinecap="round" />
        </g>
      ))}
      <g className="iso-bob">
        <Box at={[0.6, -3.6, 1.9]} size={[2.6, 2, 0.4]} f={MID} />
        <Label at={[1.9, -2.6, 2.3]} size={14}>3 MIN</Label>
      </g>
      <Wire points={[[1.9, -1.6, 2.1], [1.9, -1.6, 0.65]]} />
    </IsoStage>
  );
}

/** 3 · Your price, stepping up. */
export function CreatorPrice() {
  return (
    <IsoStage label="Set your pricing">
      <Floor level={-2} />
      <Box at={[-1, -3.4, -2]} size={[2.4, 2.4, 5]} />
      <Label at={[0.2, -2.2, 3]} size={15}>85 cr</Label>
      <Box at={[-1, -1, -2]} size={[2.4, 2.4, 3.2]} f={SOFT} />
      <Label at={[0.2, 0.2, 1.2]} size={15}>32 cr</Label>
      <Box at={[-1, 1.4, -2]} size={[2.4, 2.4, 1.6]} />
      <Label at={[0.2, 2.6, -0.4]} size={15}>20 cr</Label>
      <Box at={[-1, -1, 1.2]} size={[2.4, 2.4, 1.8]} ghost />
      <Box at={[-1, 1.4, -0.4]} size={[2.4, 2.4, 1.6]} ghost />
      <Box at={[1.4, -3.4, -2]} size={[2.4, 2.4, 0.3]} />
      <Box at={[1.4, -1, -2]} size={[2.4, 2.4, 0.3]} />
      <Wire points={[[1.4, 2.6, -0.4], [1.4, 0.2, 1.2], [1.4, -2.2, 3]]} dashed />
    </IsoStage>
  );
}

/** 4 · Signed, published, and the runs start climbing. */
export function CreatorPublish() {
  const line: [number, number][] = [[-10, 232], [56, 196], [104, 214], [166, 118], [224, 150], [262, 84], [310, 104]];
  const d = `M ${line.map((p) => p.join(" ")).join(" L ")}`;
  return (
    <IsoStage label="Sign the contract and publish">
      <g stroke="#dcdcdc" fill="none">
        <path d="M -10 160 L 90 102 L 150 136 L 230 90 L 310 136" strokeDasharray="4 4" />
        <path d="M -10 290 L 120 215 M 40 320 L 200 228 M 180 320 L 310 245" strokeDasharray="4 4" />
      </g>
      <path d={`${d} L 310 300 L -10 300 Z`} fill="#ececec" />
      <path d={`${d} L 310 82 L 262 56 L 224 120 L 166 88 L 104 184 L 56 166 L -10 202 Z`} fill="#fbfbfb" stroke="#c6c6c6" />
      <path d={d} fill="none" stroke="#c6c6c6" />
      <path d="M 224 0 V 300" stroke={INK} strokeWidth="1.2" />
      <path d="M 104 0 V 214" stroke="#8a8a8a" strokeDasharray="4 4" />
      <ellipse cx="224" cy="150" rx="6" ry="8" transform="rotate(30 224 150)" fill={INK} />
      <g className="iso-bob">
        <polygon points={poly([[-3.4, -0.4, 3], [-1.6, -0.4, 3], [-1.6, 1.4, 3], [-3.4, 1.4, 3]])} fill="#fff" stroke="#c6c6c6" />
        <Label at={[-2.5, 0.5, 3]} size={14}>LIVE</Label>
      </g>
    </IsoStage>
  );
}
