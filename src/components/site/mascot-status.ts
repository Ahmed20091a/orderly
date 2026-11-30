/** Last known state of the 3D robot, read by the ?debug=1 badge. */
export function setBotStatus(text: string) {
  (window as unknown as { __botStatus?: string }).__botStatus = text;
}
