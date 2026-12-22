/**
 * The description that /docs/mcp gives the MCP `search` tool, or undefined when
 * the release does not offer the tool, so that the tool list must not have it.
 */
export function expectedSearchToolDescription(
  capabilities: readonly { interface: string; name: string; status: string }[],
): string | undefined {
  const released = capabilities.some(
    (capability) => capability.interface === "mcp" && capability.name === "search" && capability.status !== "gated",
  );
  return released
    ? "Find code and text in the indexed repository by name, words or pattern. Refreshes a stale local index first."
    : undefined;
}
