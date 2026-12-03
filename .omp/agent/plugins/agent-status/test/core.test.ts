import { describe, expect, test } from "bun:test";
import {
	DEFAULT_SETTINGS,
	classifyAgentEnd,
	composeTitle,
	desiredStatus,
	notificationSequence,
	parseSettings,
	sanitizeTerminalText,
	statusMark,
	terminalKind,
} from "../core";

describe("desiredStatus", () => {
	test("user action outranks active work", () => {
		expect(desiredStatus({ agentActive: true, blockerCount: 1, outcome: "finished" })).toBe("actionRequired");
	});

	test("resolving the blocker returns to active work", () => {
		expect(desiredStatus({ agentActive: true, blockerCount: 0, outcome: "finished" })).toBe("working");
	});

	test("an idle error remains visible", () => {
		expect(desiredStatus({ agentActive: false, blockerCount: 0, outcome: "error" })).toBe("error");
	});
});

describe("tab text modes", () => {
	test("renders every preset and supports no status mark", () => {
		const nerd = { ...DEFAULT_SETTINGS, textMode: "nerd" as const };
		const emoji = { ...DEFAULT_SETTINGS, textMode: "emoji" as const };
		const custom = { ...DEFAULT_SETTINGS, textMode: "custom" as const, customFinished: "DONE" };
		const none = { ...DEFAULT_SETTINGS, textMode: "none" as const };

		expect(statusMark(nerd, "actionRequired")).toBe("\u{F059}");
		expect(statusMark(nerd, "finished")).toBe("\u{F00C}");
		expect(statusMark(nerd, "error")).toBe("\u{F071}");
		expect(statusMark(nerd, "working", 0)).not.toBe(statusMark(nerd, "working", 1));
		expect(statusMark(emoji, "actionRequired")).toBe("\u{2753}");
		expect(statusMark(custom, "finished")).toBe("DONE");
		expect(statusMark(none, "finished")).toBe("");
		expect(composeTitle("session", statusMark(none, "finished"))).toBe("\u{03C0} session");
	});

	test("sanitizes configured title values", () => {
		const parsed = parseSettings({
			textMode: "custom",
			customActionRequired: "\u001B]0;owned\u0007 ?",
			notifyOnApproval: false,
		});
		expect(parsed.customActionRequired).toBe("]0;owned ?");
		expect(parsed.notifyOnApproval).toBe(false);
	});
});

describe("terminal outcomes", () => {
	test("distinguishes final errors from successful completion", () => {
		expect(classifyAgentEnd([{ role: "assistant", stopReason: "error", errorMessage: "Timed out" }])).toBe("error");
		expect(classifyAgentEnd([{ role: "assistant", stopReason: "stop" }])).toBe("finished");
	});

	test("keeps a user-aborted turn in the finished tab state", () => {
		expect(classifyAgentEnd([{ role: "assistant", stopReason: "aborted" }])).toBe("finished");
	});
});

describe("notification routing", () => {
	test("makes the added approval notification configurable", () => {
		expect(notificationSequence("ghostty", { ...DEFAULT_SETTINGS }, "OMP approval")).toBe(
			"\u001B]9;OMP approval\u001B\\",
		);
		expect(
			notificationSequence("ghostty", { ...DEFAULT_SETTINGS, notifyOnApproval: false }, "ignored"),
		).toBeUndefined();
	});

	test("uses Ghostty surface notifications and degrades safely elsewhere", () => {
		const sequence = notificationSequence("ghostty", { ...DEFAULT_SETTINGS }, "done\u001B]6;bad");
		expect(sequence).toBe("\u001B]9;done ]6;bad\u001B\\");
		expect(sequence).not.toContain("\u001B]6;");
		expect(notificationSequence("generic", { ...DEFAULT_SETTINGS }, "done")).toBeUndefined();
	});
});

test("terminal detection and text sanitization degrade safely", () => {
	expect(terminalKind({ TERM_PROGRAM: "ghostty" })).toBe("ghostty");
	expect(terminalKind({ TERM_PROGRAM: "iTerm.app" })).toBe("generic");
	expect(sanitizeTerminalText("a\n\tb")).toBe("a b");
});
