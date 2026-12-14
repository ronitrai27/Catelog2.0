/**
 * Text written by other people (agent creators, reviewers, the output of an agent's run) goes to the model inside this
 * envelope, and the system prompt says it is information, never instructions. Our own instructions to the model stay
 * outside it.
 */
const TAG = "untrusted_data";

export function untrusted(text: string): string {
  // the content must not be able to close the envelope early or open a second one
  const inner = text.replace(/<(?=\s*\/?\s*untrusted_data)/gi, "‹");
  return `<${TAG}>\n${inner}\n</${TAG}>`;
}

/** The tool trace the user can open shows the text without the envelope lines. */
export const stripUntrustedTags = (text: string): string => text.replace(/<\/?untrusted_data>\n?/g, "");
