import { expect, type Locator, type Page } from "@playwright/test";

const SETTLE_TIMEOUT_MS = 5_000;
const ARROW_PRESS_LIMIT = 240;
// A key press can be lost while the browser is still animating the last one.
const ARROW_MISS_LIMIT = 3;
const TAB_EXIT_LIMIT = 80;

type WrapperSnapshot = {
  role: string | null;
  tabindex: string | null;
  ariaLabel: string | null;
  clientWidth: number;
  scrollWidth: number;
  scrollLeft: number;
  overflow: number;
  tableLabel: string;
  lastHeaderText: string;
  lastHeaderInside: boolean;
  lastHeaderRight: number | null;
  contentRight: number;
};

async function readSnapshot(wrapper: Locator): Promise<WrapperSnapshot> {
  return wrapper.evaluate((element) => {
    const node = element as HTMLElement;
    const table = node.querySelector("table");
    const wrapperRect = node.getBoundingClientRect();
    const labelledBy = table?.getAttribute("aria-labelledby")?.trim() ?? "";
    const labelledByText = labelledBy
      ? labelledBy
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
          .filter(Boolean)
          .join(" ")
      : "";
    const caption = table?.querySelector("caption")?.textContent?.trim() ?? "";
    const tableLabel =
      table?.getAttribute("aria-label")?.trim() || labelledByText || caption || "unlabelled table";

    const headerCells = table
      ? Array.from(table.querySelectorAll<HTMLElement>("thead tr:last-child th"))
      : [];
    const lastHeader =
      headerCells.length > 0
        ? headerCells[headerCells.length - 1]
        : (table?.querySelector<HTMLElement>("tr:first-child > :last-child") ?? null);
    const headerRect = lastHeader?.getBoundingClientRect() ?? null;
    const contentLeft = wrapperRect.left + node.clientLeft;
    const contentRight = contentLeft + node.clientWidth;
    const tolerance = 2;
    const lastHeaderInside = headerRect
      ? headerRect.left >= contentLeft - tolerance && headerRect.right <= contentRight + tolerance
      : false;

    return {
      role: node.getAttribute("role"),
      tabindex: node.getAttribute("tabindex"),
      ariaLabel: node.getAttribute("aria-label"),
      clientWidth: node.clientWidth,
      scrollWidth: node.scrollWidth,
      scrollLeft: node.scrollLeft,
      overflow: node.scrollWidth - node.clientWidth,
      tableLabel,
      lastHeaderText: lastHeader?.textContent?.replace(/\s+/g, " ").trim() ?? "",
      lastHeaderInside,
      lastHeaderRight: headerRect ? headerRect.right : null,
      contentRight,
    };
  });
}

function contextFor(route: string, width: number, label: string, snapshot: WrapperSnapshot): string {
  return `${route} ${width}px: "${label}" (scrollWidth ${snapshot.scrollWidth}, clientWidth ${snapshot.clientWidth}, overflow ${snapshot.overflow}px)`;
}

async function waitForSettledState(wrapper: Locator): Promise<WrapperSnapshot> {
  const deadline = Date.now() + SETTLE_TIMEOUT_MS;
  let snapshot = await readSnapshot(wrapper);
  while (Date.now() < deadline) {
    const overflowing = snapshot.scrollWidth > snapshot.clientWidth;
    const settled = overflowing
      ? snapshot.role === "region" &&
        snapshot.tabindex === "0" &&
        Boolean(snapshot.ariaLabel?.trim())
      : snapshot.tabindex === null;
    if (settled) return snapshot;
    await new Promise((resolve) => setTimeout(resolve, 50));
    snapshot = await readSnapshot(wrapper);
  }
  return snapshot;
}

type PreviousTabbable = { tag: string; text: string; focused: boolean };

async function focusPreviousTabbable(wrapper: Locator): Promise<PreviousTabbable | null> {
  return wrapper.evaluate((element) => {
    const target = element as HTMLElement;
    const selector = [
      "a[href]",
      "area[href]",
      "button",
      "input",
      "select",
      "textarea",
      "summary",
      "iframe",
      "object",
      "embed",
      "[contenteditable]",
      "[tabindex]",
    ].join(",");

    const isTabbable = (candidate: HTMLElement) => {
      if (candidate === target) return false;
      if (candidate.matches(":disabled")) return false;
      if (candidate.closest("[inert]")) return false;
      if (candidate.closest('[aria-hidden="true"]')) return false;
      const style = window.getComputedStyle(candidate);
      if (style.display === "none" || style.visibility === "hidden") return false;
      const tabindexAttr = candidate.getAttribute("tabindex");
      if (tabindexAttr !== null) {
        const tabindex = Number.parseInt(tabindexAttr, 10);
        if (!Number.isFinite(tabindex) || tabindex < 0) return false;
      }
      const closedDetails = candidate.closest("details:not([open])");
      if (closedDetails && !candidate.closest("summary")) return false;
      const rect = candidate.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      return true;
    };

    const candidates = Array.from(document.querySelectorAll<HTMLElement>(selector));
    const previous = candidates
      .filter((candidate) => {
        if (candidate === target || target.contains(candidate)) return false;
        const relation = target.compareDocumentPosition(candidate);
        return Boolean(relation & Node.DOCUMENT_POSITION_PRECEDING);
      })
      .filter(isTabbable)
      .pop();

    if (!previous) return null;
    previous.focus();
    return {
      tag: previous.tagName.toLowerCase(),
      text: (
        previous.getAttribute("aria-label") ??
        previous.textContent ??
        ""
      )
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 80),
      focused: document.activeElement === previous,
    };
  });
}

async function describeActiveElement(page: Page): Promise<string> {
  return page.evaluate(() => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement)) return "no element";
    const label =
      active.getAttribute("aria-label") ??
      active.textContent?.replace(/\s+/g, " ").trim().slice(0, 60) ??
      "";
    return `<${active.tagName.toLowerCase()}> ${JSON.stringify(label)}`;
  });
}

async function enterWithTab(
  page: Page,
  wrapper: Locator,
  context: string,
): Promise<void> {
  const previous = await focusPreviousTabbable(wrapper);
  if (!previous) {
    throw new Error(`${context} has no preceding tabbable element to start the Tab entry check`);
  }
  if (!previous.focused) {
    throw new Error(
      `${context} could not focus the preceding tabbable element <${previous.tag}> ${JSON.stringify(previous.text)}`,
    );
  }

  let entered = false;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await page.keyboard.press("Tab");
    entered = await wrapper.evaluate((element) => element === document.activeElement);
    if (entered) break;
    const movedPast = await wrapper.evaluate((element) => {
      const active = document.activeElement;
      if (!(active instanceof HTMLElement)) return true;
      if (element.contains(active)) return true;
      const relation = element.compareDocumentPosition(active);
      return Boolean(relation & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    if (movedPast) break;
  }

  if (!entered) {
    const focused = await describeActiveElement(page);
    throw new Error(
      `${context} overflows but Tab from the preceding element <${previous.tag}> ${JSON.stringify(previous.text)} did not focus the region. Focus is on ${focused}.`,
    );
  }
}

async function waitForScrollToStop(wrapper: Locator): Promise<WrapperSnapshot> {
  let snapshot = await readSnapshot(wrapper);
  for (let wait = 0; wait < 40; wait += 1) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    const next = await readSnapshot(wrapper);
    if (next.scrollLeft === snapshot.scrollLeft) return next;
    snapshot = next;
  }
  return snapshot;
}

async function bringLastHeaderInside(
  page: Page,
  wrapper: Locator,
  context: string,
): Promise<void> {
  let snapshot = await waitForScrollToStop(wrapper);
  let presses = 0;
  let misses = 0;
  while (!snapshot.lastHeaderInside && presses < ARROW_PRESS_LIMIT) {
    const previousScrollLeft = snapshot.scrollLeft;
    await page.keyboard.press("ArrowRight");
    let changed = false;
    for (let wait = 0; wait < 40; wait += 1) {
      snapshot = await readSnapshot(wrapper);
      if (snapshot.lastHeaderInside || snapshot.scrollLeft !== previousScrollLeft) {
        changed = true;
        break;
      }
      await page.waitForTimeout(25);
    }
    presses += 1;
    misses = changed ? 0 : misses + 1;
    if (misses >= ARROW_MISS_LIMIT) break;
    if (!snapshot.lastHeaderInside) snapshot = await waitForScrollToStop(wrapper);
  }

  expect(
    snapshot.lastHeaderInside,
    `${context} could not bring the last column header ${JSON.stringify(snapshot.lastHeaderText)} inside the wrapper with ArrowRight after ${presses} presses (scrollLeft ${snapshot.scrollLeft}, header right ${snapshot.lastHeaderRight ?? "missing"}, content right ${snapshot.contentRight})`,
  ).toBe(true);
}

async function leaveRegionWithTabAndShiftTab(
  page: Page,
  wrapper: Locator,
  context: string,
): Promise<void> {
  let leftForward = false;
  let tabs = 0;
  for (; tabs < TAB_EXIT_LIMIT; tabs += 1) {
    await page.keyboard.press("Tab");
    const stillInside = await wrapper.evaluate((element) => {
      const active = document.activeElement;
      return active === element || (active instanceof Node && element.contains(active));
    });
    if (!stillInside) {
      leftForward = true;
      break;
    }
  }
  expect(
    leftForward,
    `${context} Tab did not leave the scroll region after ${tabs} presses (scrollLeft ${await wrapper.evaluate((element) => (element as HTMLElement).scrollLeft)})`,
  ).toBe(true);

  await wrapper.focus();
  await expect(wrapper, `${context} could not restore focus for the Shift+Tab exit check`).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect
    .poll(
      () =>
        wrapper.evaluate((element) => {
          const active = document.activeElement;
          return !(active === element || (active instanceof Node && element.contains(active)));
        }),
      {
        message: `${context} Shift+Tab did not leave the scroll region`,
        timeout: 2_000,
      },
    )
    .toBe(true);
}

async function assertUniqueRegionLabels(page: Page, route: string, width: number): Promise<void> {
  const regions = await page.evaluate(() => {
    return Array.from(document.querySelectorAll<HTMLElement>('[role="region"]')).map((element) => {
      const labelledBy = element.getAttribute("aria-labelledby")?.trim() ?? "";
      const labelledByText = labelledBy
        ? labelledBy
            .split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
            .filter(Boolean)
            .join(" ")
        : "";
      return {
        label: (element.getAttribute("aria-label") ?? labelledByText).trim(),
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
      };
    });
  });

  const byLabel = new Map<string, Array<{ clientWidth: number; scrollWidth: number }>>();
  for (const region of regions) {
    if (!region.label) continue;
    const entries = byLabel.get(region.label) ?? [];
    entries.push({ clientWidth: region.clientWidth, scrollWidth: region.scrollWidth });
    byLabel.set(region.label, entries);
  }

  const duplicates = [...byLabel.entries()].filter(([, entries]) => entries.length > 1);
  expect(
    duplicates.map(
      ([label, entries]) =>
        `${route} ${width}px: duplicate region label "${label}" appears ${entries.length} times (${entries
          .map((entry) => `scrollWidth ${entry.scrollWidth}, clientWidth ${entry.clientWidth}`)
          .join("; ")})`,
    ),
    `${route} ${width}px: every region label must be unique`,
  ).toEqual([]);
}

/**
 * Check every visible scrollable table on the page at the current viewport.
 *
 * Overflowing tables must be named regions in the tab order, reachable with
 * real Tab presses, scroll with ArrowRight to the last column header, and let
 * Tab and Shift+Tab leave. Fitting tables must not keep a tabindex. Region
 * labels on the page must be unique.
 */
export async function expectScrollableTables(
  page: Page,
  route: string,
  width: number,
): Promise<void> {
  const wrappers = page.locator("main .table-scroll-wrapper, main .table-scroll");
  const count = await wrappers.count();

  for (let index = 0; index < count; index += 1) {
    const wrapper = wrappers.nth(index);
    if (!(await wrapper.isVisible())) continue;
    const snapshot = await waitForSettledState(wrapper);
    const label = (snapshot.ariaLabel ?? snapshot.tableLabel).trim() || `table ${index + 1}`;
    const context = contextFor(route, width, label, snapshot);
    const overflowing = snapshot.scrollWidth > snapshot.clientWidth;

    if (overflowing) {
      expect(snapshot.role, `${context} overflows but role is ${JSON.stringify(snapshot.role)}`).toBe(
        "region",
      );
      expect(
        snapshot.ariaLabel?.trim() ?? "",
        `${context} overflows without an accessible label (table label ${JSON.stringify(snapshot.tableLabel)})`,
      ).not.toBe("");
      expect(
        snapshot.ariaLabel ?? "",
        `${context} overflows but its label does not say it is horizontally scrollable`,
      ).toMatch(/horizontally scrollable/i);
      expect(
        snapshot.tabindex,
        `${context} overflows but tabindex is ${JSON.stringify(snapshot.tabindex)}`,
      ).toBe("0");

      await enterWithTab(page, wrapper, context);

      const beforeScroll = await wrapper.evaluate((element) => (element as HTMLElement).scrollLeft);
      await page.keyboard.press("ArrowRight");
      await expect
        .poll(() => wrapper.evaluate((element) => (element as HTMLElement).scrollLeft), {
          message: `${context} ArrowRight did not move scrollLeft from ${beforeScroll}`,
          timeout: 3_000,
        })
        .toBeGreaterThan(beforeScroll);

      await bringLastHeaderInside(page, wrapper, context);
      await leaveRegionWithTabAndShiftTab(page, wrapper, context);
    } else {
      expect(
        snapshot.tabindex,
        `${context} fits without overflow but keeps tabindex ${JSON.stringify(snapshot.tabindex)}`,
      ).toBeNull();
      expect(
        snapshot.role,
        `${context} fits without overflow but keeps role ${JSON.stringify(snapshot.role)}`,
      ).toBeNull();
      expect(
        snapshot.ariaLabel,
        `${context} fits without overflow but keeps aria-label ${JSON.stringify(snapshot.ariaLabel)}`,
      ).toBeNull();
    }
  }

  await assertUniqueRegionLabels(page, route, width);
}
