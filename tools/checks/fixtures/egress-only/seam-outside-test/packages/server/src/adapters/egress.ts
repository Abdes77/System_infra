let current: unknown;
export function setEgressForTests(egress: unknown): void {
  current = egress;
}
export const egress = () => current;
