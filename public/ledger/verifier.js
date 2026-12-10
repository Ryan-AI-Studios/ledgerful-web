// Offline WebCrypto verifier for the public ledger bundle.
// External script (not inline) so production CSP script-src 'self' allows it
// when served from the site. Local pages read only the two user-selected files.
//
// Track 0075 (RT-X0): free-text entry fields and status hashes are rendered via
// textContent / createElement only — never string-built into innerHTML.
//
// Track 0072: dual-path by sig_version — v1/missing re-verifies the published
// five-field Ed25519 basis; v2+ is honesty-fenced (provenance fields redacted).
(function () {
  const statusEl = document.getElementById("status");
  const resultsEl = document.getElementById("results");

  async function loadBytes(name) {
    const res = await fetch(name, { mode: "same-origin", redirect: "error" });
    if (!res.ok) throw new Error("Failed to load " + name + ": " + res.status);
    return res.arrayBuffer();
  }

  function decodeUtf8(bytes, name) {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw new Error(name + " is not valid UTF-8");
    }
  }

  function parseObject(text, name) {
    let value;
    try {
      value = JSON.parse(text);
    } catch {
      throw new Error(name + " is not valid JSON");
    }
    if (value === null || Array.isArray(value) || typeof value !== "object") {
      throw new Error(name + " must contain a JSON object");
    }
    return value;
  }

  function hexToBytes(hex, size, field) {
    if (typeof hex !== "string" || hex.length !== size * 2 || !/^[a-f\d]+$/i.test(hex)) {
      throw new Error(field + " has an invalid Ed25519 encoding");
    }
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < hex.length; i += 2) {
      bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16);
    }
    return bytes;
  }

  class Ed25519Unavailable extends Error {}

  async function verifyEd25519(keyBytes, sigBytes, payloadBytes) {
    for (const alg of ["Ed25519", "NODE-ED25519"]) {
      try {
        const key = await window.crypto.subtle.importKey(
          "raw",
          keyBytes,
          { name: alg, namedCurve: alg },
          false,
          ["verify"],
        );
        return await window.crypto.subtle.verify(key.algorithm.name, key, sigBytes, payloadBytes);
      } catch (err) {
        if (err.name !== "NotSupportedError") throw err;
      }
    }
    throw new Ed25519Unavailable("Ed25519 is unavailable in this browser. Use the CLI verifier instead.");
  }

  async function sha256Hex(data) {
    const digest = await window.crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  // DOM-safe helpers: free-text fields always go through textContent, never innerHTML.
  function appendCell(tr, v) {
    const td = document.createElement("td");
    td.textContent = v == null ? "" : String(v);
    tr.appendChild(td);
  }

  function appendStatusCell(tr, label, cls) {
    const td = document.createElement("td");
    td.textContent = label;
    td.className = cls;
    tr.appendChild(td);
  }

  function appendText(parent, text) {
    parent.appendChild(document.createTextNode(text));
  }

  function appendStatusLabel(parent, label, cls) {
    const span = document.createElement("span");
    span.textContent = label;
    span.className = cls;
    parent.appendChild(span);
  }

  function expectedEntriesDigest(manifest, entriesBytes, hasManifestSignature) {
    const digest = manifest.entriesSha256;
    if (manifest.bundleType === "sample" && !hasManifestSignature) {
      const descriptors = Array.isArray(manifest.files)
        ? manifest.files.filter((file) => file?.name === "entries.ndjson")
        : [];
      const [entry] = descriptors;
      if (descriptors.length !== 1 || typeof entry.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(entry.sha256) ||
          !Number.isSafeInteger(entry.size) || entry.size < 0) {
        throw new Error("Unsigned sample must describe exactly one entries.ndjson file with its SHA-256 and byte size");
      }
      if (Object.hasOwn(manifest, "entriesSha256") && digest !== entry.sha256) {
        throw new Error("Unsigned sample has conflicting entries SHA-256 hashes");
      }
      if (entry.size !== entriesBytes.byteLength) {
        throw new Error("entries.ndjson byte size does not match the unsigned sample manifest");
      }
      return entry.sha256;
    }
    if (typeof digest !== "string" || !digest) {
      throw new Error("manifest.json is missing the entries SHA-256 hash");
    }
    return digest;
  }

  async function verifyBundle(manifestBytes, entriesBytes) {
    const manifest = parseObject(decodeUtf8(manifestBytes, "manifest.json"), "manifest.json");
    const sigHex = manifest.signature;
    const pubHex = manifest.publicKey;

    let manifestValid = false;
    const hasManifestSignature = sigHex != null || pubHex != null;
    if (hasManifestSignature) {
      const sigBytes = hexToBytes(sigHex, 64, "Manifest signature");
      const pubBytes = hexToBytes(pubHex, 32, "Manifest public key");
      const canonical = JSON.parse(JSON.stringify(manifest));
      canonical.signature = null;
      canonical.publicKey = null;
      canonical.publicKeyFingerprint = null;
      const canonicalText = JSON.stringify(canonical);
      manifestValid = await verifyEd25519(
        pubBytes,
        sigBytes,
        new TextEncoder().encode(canonicalText),
      );
    }

    const manifestStatus = document.createElement("p");
    const manifestStrong = document.createElement("strong");
    manifestStrong.textContent = "Manifest:";
    manifestStatus.appendChild(manifestStrong);
    appendText(manifestStatus, " ");
    if (manifestValid) {
      appendStatusLabel(manifestStatus, "VALID", "valid");
    } else if (hasManifestSignature) {
      appendStatusLabel(manifestStatus, "INVALID", "invalid");
    } else {
      appendStatusLabel(manifestStatus, "UNSIGNED", "unsigned");
    }
    resultsEl.appendChild(manifestStatus);

    if (manifest.chainHead) {
      const chainP = document.createElement("p");
      const chainStrong = document.createElement("strong");
      chainStrong.textContent = "Chain head:";
      chainP.appendChild(chainStrong);
      appendText(chainP, " present (length=");
      appendText(
        chainP,
        String(
          manifest.chainHead.length != null ? manifest.chainHead.length : "?",
        ),
      );
      appendText(
        chainP,
        "). Full prev_hash walk is not re-verified offline (prev_hash redacted).",
      );
      resultsEl.appendChild(chainP);
    }

    const expectedEntriesHash = expectedEntriesDigest(manifest, entriesBytes, hasManifestSignature);
    const actualEntriesHash = await sha256Hex(entriesBytes);
    const entriesHashMatch = expectedEntriesHash === actualEntriesHash;
    const entriesStatus = document.createElement("p");
    const entriesStrong = document.createElement("strong");
    entriesStrong.textContent = "Entries:";
    entriesStatus.appendChild(entriesStrong);
    appendText(entriesStatus, " ");
    if (entriesHashMatch) {
      appendStatusLabel(entriesStatus, "MATCH", "valid");
      appendText(entriesStatus, " (");
      appendText(entriesStatus, actualEntriesHash);
      appendText(entriesStatus, ")");
    } else {
      appendStatusLabel(entriesStatus, "MISMATCH", "invalid");
      appendText(entriesStatus, " (expected ");
      appendText(entriesStatus, expectedEntriesHash);
      appendText(entriesStatus, ", got ");
      appendText(entriesStatus, actualEntriesHash);
      appendText(entriesStatus, ")");
    }
    resultsEl.appendChild(entriesStatus);

    const note = document.createElement("div");
    note.className = "note";
    note.textContent =
      "SIGNATURE: v2 rows are not re-verified offline (v2 provenance fields redacted; verify with local ledgerful verify --signatures). v1 rows use the legacy five-field basis.";
    resultsEl.appendChild(note);

    const lines = decodeUtf8(entriesBytes, "entries.ndjson").split("\n").filter((line) => line.trim());
    if (manifest.entryCount != null && manifest.entryCount !== lines.length) {
      throw new Error("entries.ndjson row count does not match the manifest");
    }

    const table = document.createElement("table");
    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    for (const h of ["tx_id", "category", "summary", "sig_version", "status"]) {
      const th = document.createElement("th");
      th.textContent = h;
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);
    const tbody = document.createElement("tbody");

    let valid = 0;
    let invalid = 0;
    let unsigned = 0;
    let v2fenced = 0;

    for (const [index, line] of lines.entries()) {
      const name = "entries.ndjson row " + (index + 1);
      const entry = parseObject(line, name);
      if (typeof entry.tx_id !== "string" || !entry.tx_id ||
          ["category", "summary", "reason", "committed_at"].some((field) =>
            entry[field] != null && typeof entry[field] !== "string")) {
        throw new Error(name + " has invalid signed fields");
      }
      // Dual-path by sig_version (default 1 when missing = historical bundles).
      const sigVersion =
        entry.sig_version == null ? 1 : Number(entry.sig_version);
      if (!Number.isSafeInteger(sigVersion) || sigVersion < 1 ||
          !["number", "string"].includes(typeof (entry.sig_version ?? 1))) {
        throw new Error(name + " has an invalid signature version");
      }
      let label = "UNSIGNED";
      let cls = "unsigned";
      if (entry.public_key != null || entry.signature != null) {
        let key;
        let sig;
        try {
          key = hexToBytes(entry.public_key, 32, "Entry public key");
          sig = hexToBytes(entry.signature, 64, "Entry signature");
        } catch {
          label = "INVALID";
          cls = "invalid";
        }
        if (key && sig && sigVersion >= 2) {
          // Honesty fence: full v2 payload fields are redacted from the public
          // allowlist; do not claim crypto verify of the free-text provenance.
          label =
            "SIGNATURE: not re-verified offline (v2 provenance fields redacted; verify with local ledgerful verify --signatures)";
          cls = "v2fence";
        } else if (key && sig) {
          // VERIFY-ON-RAW: legacy five-field basis uses raw published fields.
          // Display uses textContent only — never merge escaping into this basis.
          const basis =
            "tx_id:" +
            entry.tx_id +
            "\ncategory:" +
            (entry.category ?? "") +
            "\nsummary:" +
            (entry.summary ?? "") +
            "\nreason:" +
            (entry.reason ?? "") +
            "\ncommitted_at:" +
            (entry.committed_at ?? "");
          const payload = new TextEncoder().encode(basis);
          try {
            const entryValid = await verifyEd25519(key, sig, payload);
            label = entryValid ? "VALID" : "INVALID";
            cls = entryValid ? "valid" : "invalid";
          } catch (err) {
            if (err instanceof Ed25519Unavailable) throw err;
            label = "INVALID";
            cls = "invalid";
          }
        }
      }
      if (cls === "valid") valid += 1;
      else if (cls === "invalid") invalid += 1;
      else if (cls === "v2fence") v2fenced += 1;
      else unsigned += 1;
      const tr = document.createElement("tr");
      appendCell(tr, entry.tx_id);
      appendCell(tr, entry.category);
      appendCell(tr, entry.summary || "");
      appendCell(tr, String(sigVersion));
      appendStatusCell(tr, label, cls);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    resultsEl.appendChild(table);

    const issues = [];
    if (hasManifestSignature && !manifestValid) issues.push("manifest signature is invalid");
    if (!entriesHashMatch) issues.push("entries SHA-256 does not match");
    if (invalid) issues.push("one or more entry signatures are invalid");
    if (issues.length) throw new Error(issues.join("; "));

    statusEl.textContent =
      "Verification complete. " +
      valid +
      " valid, " +
      invalid +
      " invalid, " +
      unsigned +
      " unsigned, " +
      v2fenced +
      " not re-verified offline (v2) of " +
      lines.length +
      " entries.";
  }

  async function runVerification(readBundle) {
    resultsEl.replaceChildren();
    statusEl.className = "";
    statusEl.textContent = "Loading bundle files...";
    if (!window.crypto?.subtle) {
      statusEl.textContent = "WebCrypto is unavailable in this browser. Use the CLI verifier instead.";
      return;
    }
    try {
      await verifyBundle(...await readBundle());
    } catch (err) {
      statusEl.textContent = err instanceof Ed25519Unavailable
        ? err.message
        : "Verification failed: " + err.message;
      statusEl.className = "invalid";
    }
  }

  if (window.location.protocol === "file:") {
    const form = document.getElementById("local-bundle");
    const fields = form.querySelector("fieldset");
    const manifestInput = document.getElementById("manifest");
    const entriesInput = document.getElementById("entries");
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (fields.disabled) return;
      fields.disabled = true;
      try {
        await runVerification(async () => {
          const manifest = manifestInput.files[0];
          const entries = entriesInput.files[0];
          if (!manifest || !entries) throw new Error("Choose both manifest.json and entries.ndjson");
          return Promise.all([manifest.arrayBuffer(), entries.arrayBuffer()]);
        });
      } finally {
        fields.disabled = false;
      }
    });
    form.hidden = false;
    statusEl.textContent = "Choose both bundle files to begin verification.";
  } else {
    void runVerification(() => Promise.all([loadBytes("manifest.json"), loadBytes("entries.ndjson")]));
  }
})();
