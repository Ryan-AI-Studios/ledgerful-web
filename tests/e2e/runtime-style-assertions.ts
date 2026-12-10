import { expect, type Page } from "@playwright/test";

export async function assertApprovedRuntimeStyles(page: Page) {
  // Raw artifact checks forbid inline styles in the emitted HTML. Next's title
  // announcer and the theme script set these values through CSSOM at runtime.
  const styles = await page.locator("[style]").evaluateAll((elements) => elements.map((element) => {
    const root = element.getRootNode();
    const announcer = root instanceof ShadowRoot &&
      root.host.localName === "next-route-announcer" && root.host.parentElement === document.body &&
      element.id === "__next-route-announcer__" && element.getAttribute("role") === "alert" &&
      element.getAttribute("aria-live") === "assertive";
    return {
      tag: element.tagName,
      style: element.getAttribute("style"),
      properties: Array.from((element as HTMLElement).style),
      announcer,
      announcerHost: element.localName === "next-route-announcer" && element.parentElement === document.body,
    };
  }));
  for (const item of styles) {
    if (item.announcerHost) {
      expect(item.properties).toEqual(["position"]);
      expect(item.style).toBe("position: absolute;");
    } else if (item.announcer) {
      expect(item.tag).toBe("DIV");
      expect(item.style).toBe("position: absolute; border: 0px; height: 1px; margin: -1px; padding: 0px; width: 1px; clip: rect(0px, 0px, 0px, 0px); overflow: hidden; white-space: nowrap; overflow-wrap: normal;");
    } else {
      expect(item.tag).toBe("HTML");
      expect(item.properties).toEqual(["color-scheme"]);
      expect(item.style).toMatch(/^color-scheme:\s*(dark|light);?\s*$/);
    }
  }
  await expect(page.locator("style")).toHaveCount(0);
}
