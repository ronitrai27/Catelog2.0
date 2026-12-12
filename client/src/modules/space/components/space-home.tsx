"use client";

import { useNewChatKey } from "./new-chat";
import { SpaceChefMascot } from "./space-chef-mascot";

/** The /space start screen. A new key throws away the previous chat's state. */
export function SpaceHome() {
  return <SpaceChefMascot key={useNewChatKey()} />;
}
