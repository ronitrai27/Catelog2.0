/* One small illustration per marketplace category, shown beside the dropdown links. */
import { Bars, Box, DARK, Floor, IsoStage, Label, MID, SOFT, Wire } from "./iso-light";

export function SkillsArt() {
  return (
    <IsoStage label="Skills">
      <Floor level={-2} />
      <Box at={[-2.4, -2.4, -2]} size={[4.8, 4.8, 0.5]} f={SOFT} />
      <Box at={[-2.4, -2.4, -0.9]} size={[4.8, 4.8, 0.5]} />
      <g className="iso-bob">
        <Box at={[-2.4, -2.4, 0.9]} size={[4.8, 4.8, 0.5]} f={MID} />
        <Label at={[0, 0, 1.4]} size={26}>SKILL.md</Label>
      </g>
      <Wire points={[[2.4, 2.4, -1.5], [2.4, 2.4, 0.9]]} />
    </IsoStage>
  );
}

export function SelfHostedArt() {
  return (
    <IsoStage label="Self-hosted agents">
      <Floor level={-2} />
      <Box at={[-2.2, -2.2, -2]} size={[4.4, 4.4, 1.2]} />
      <Box at={[-1.8, -1.8, -0.8]} size={[3.6, 3.6, 1.2]} f={SOFT} />
      <Box at={[-1.4, -1.4, 0.4]} size={[2.8, 2.8, 1.6]} />
      <Label at={[0, 0, 2]} size={20}>YOURS</Label>
      <Bars at={[-1.9, 2.2, -1.2]} w={1.8} />
      <Bars at={[-1.5, 1.8, 0.1]} w={1.8} />
      <Wire points={[[2.2, 2.2, -2], [2.2, 2.2, -0.8], [1.8, 1.8, -0.8], [1.8, 1.8, 0.4], [1.4, 1.4, 0.4], [1.4, 1.4, 2]]} />
    </IsoStage>
  );
}

export function HostedArt() {
  return (
    <IsoStage label="Hosted agents">
      <Floor level={-2} />
      <Box at={[-3, -3, -2]} size={[2.6, 2.6, 4]} />
      <Box at={[0.4, -3, -2]} size={[2.6, 2.6, 2.6]} f={SOFT} />
      <Box at={[-3, 0.4, -2]} size={[2.6, 2.6, 2.6]} f={SOFT} />
      <Box at={[0.4, 0.4, -2]} size={[2.6, 2.6, 1.4]} />
      <g className="iso-bob">
        <Box at={[-0.8, -0.8, 2.2]} size={[1.6, 1.6, 1]} f={DARK} />
      </g>
      <Wire points={[[-1.7, -1.7, 2], [0, 0, 2.2], [1.7, 1.7, -0.6]]} />
    </IsoStage>
  );
}

export function AutomationsArt() {
  return (
    <IsoStage label="Automations">
      <Floor level={-1} />
      <Box at={[-4.4, 1.6, -1]} size={[2, 2, 1]} />
      <Box at={[-1, -1, -1]} size={[2, 2, 2]} f={SOFT} />
      <Box at={[2.4, -3.6, -1]} size={[2, 2, 3]} />
      <Label at={[-3.4, 2.6, 0]} size={18}>IN</Label>
      <Label at={[0, 0, 1]} size={18}>RUN</Label>
      <Label at={[3.4, -2.6, 2]} size={18}>OUT</Label>
      <Wire dashed points={[[-3.4, 1.6, -0.5], [-3.4, 0, -0.5], [-1, 0, -0.5]]} />
      <Wire dashed points={[[0, -1, 0.5], [0, -2.6, 0.5], [2.4, -2.6, 0.5]]} />
    </IsoStage>
  );
}
