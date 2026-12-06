import assert from "node:assert/strict";
import test from "node:test";
import { agentOwnedContactIds, dialListProfiles, importAssignee } from "../../src/lib/command-crm/agent-import-policy";
import { draftsToCsv, parsePdfLeadText } from "../../src/lib/command-crm/pdf-lead-import";
import { guessCsvMapping, parseCsv, previewCsv } from "../../src/lib/command-crm/csv-import";

test("agent import policy pins assignment and dial lists to the importing profile", () => {
  assert.equal(importAssignee("agent", "agent-a", "agent-b"), "agent-a");
  assert.equal(importAssignee("owner", "owner-profile", "agent-b"), "agent-b");
  assert.deepEqual(dialListProfiles("agent", "agent-a", ["agent-b"]), ["agent-a"]);
  assert.deepEqual(dialListProfiles("owner", "owner-profile", ["agent-b"]), ["agent-b"]);
  assert.deepEqual(agentOwnedContactIds(["a", "b", "a"], ["a"]), ["a", "a"]);
});

test("PDF form text produces editable direct-mail CSV with no consent columns", () => {
  const draft = parsePdfLeadText(`
    Full Name: Avery Example
    Phone: (555) 010-0123
    Address: 123 Example Street
    City: Sacramento
    State: CA
    ZIP: 95814
    Date of Birth: 03/14/1958
    Beneficiary: Jamie Example
    Coverage Amount: $15,000
  `, 1);
  assert.equal(draft.fields.fullName, "Avery Example");
  assert.equal(draft.fields.phone, "(555) 010-0123");
  assert.equal(draft.fields.state, "CA");
  assert.deepEqual(draft.lowConfidence, ["age"]);
  const rows = parseCsv(draftsToCsv([draft], "reply-card.pdf"));
  assert.ok(!rows[0].some((header) => /consent/i.test(header)));
  assert.equal(rows[1][10], "Direct mail · reply-card.pdf");
  const preview = previewCsv(rows, guessCsvMapping(rows[0]));
  assert.equal(preview[0].outcome, "new");
  assert.equal(preview[0].lead?.consentSource, null);
  assert.equal(preview[0].lead?.profile.address, "123 Example Street");
  assert.equal(preview[0].lead?.profile.source_label, "Direct mail · reply-card.pdf");
});

test("unlabelled and OCR-like partial PDF text is kept review-first and highlighted", () => {
  const draft = parsePdfLeadText("Avery Examp1e\n555 O10 0123\n123 Example St", 2);
  assert.ok(draft.lowConfidence.includes("fullName"));
  assert.ok(draft.lowConfidence.includes("phone"));
  assert.ok(draft.lowConfidence.includes("state"));
});
