export type AgentStatus = "working" | "actionRequired" | "finished" | "error";
export type TextMode = "custom" | "nerd" | "emoji" | "none";
export type TerminalKind = "ghostty" | "generic";

export interface AgentStatusSettings {
	textMode: TextMode;
	customWorking: string;
	customActionRequired: string;
	customFinished: string;
	customError: string;
	notifyOnApproval: boolean;
}

export interface StatusSnapshot {
	agentActive: boolean;
	blockerCount: number;
	outcome: "finished" | "error";
}

export const DEFAULT_SETTINGS: Readonly<AgentStatusSettings> = {
	textMode: "emoji",
	customWorking: "~",
	customActionRequired: "?",
	customFinished: "+",
	customError: "x",
	notifyOnApproval: true,
};

const SPINNER = [
	"\u{280B}",
	"\u{2819}",
	"\u{2839}",
	"\u{2838}",
	"\u{283C}",
	"\u{2834}",
	"\u{2826}",
	"\u{2827}",
	"\u{2807}",
	"\u{280F}",
] as const;

const NERD_MARKS = {
	actionRequired: "\u{F059}",
	finished: "\u{F00C}",
	error: "\u{F071}",
} as const;

const EMOJI_MARKS = {
	working: "\u{23F3}",
	actionRequired: "\u{2753}",
	finished: "\u{2705}",
	error: "\u{274C}",
} as const;

const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F-\u009F]/g;

function isTextMode(value: unknown): value is TextMode {
	return value === "custom" || value === "nerd" || value === "emoji" || value === "none";
}

function configuredString(raw: Record<string, unknown>, key: keyof AgentStatusSettings, fallback: string): string {
	const value = raw[key];
	return typeof value === "string" ? sanitizeTerminalText(value, 32) : fallback;
}

export function parseSettings(raw: Record<string, unknown>): AgentStatusSettings {
	return {
		textMode: isTextMode(raw.textMode) ? raw.textMode : DEFAULT_SETTINGS.textMode,
		customWorking: configuredString(raw, "customWorking", DEFAULT_SETTINGS.customWorking),
		customActionRequired: configuredString(raw, "customActionRequired", DEFAULT_SETTINGS.customActionRequired),
		customFinished: configuredString(raw, "customFinished", DEFAULT_SETTINGS.customFinished),
		customError: configuredString(raw, "customError", DEFAULT_SETTINGS.customError),
		notifyOnApproval:
			typeof raw.notifyOnApproval === "boolean" ? raw.notifyOnApproval : DEFAULT_SETTINGS.notifyOnApproval,
	};
}

export function sanitizeTerminalText(value: string, maximumLength = 160): string {
	const clean = value.replace(CONTROL_CHARACTERS, " ").replace(/\s+/g, " ").trim();
	if (clean.length <= maximumLength) return clean;
	return `${clean.slice(0, Math.max(0, maximumLength - 1))}\u{2026}`;
}

export function desiredStatus(snapshot: StatusSnapshot): AgentStatus {
	if (snapshot.blockerCount > 0) return "actionRequired";
	if (snapshot.agentActive) return "working";
	return snapshot.outcome;
}

export function statusMark(settings: AgentStatusSettings, status: AgentStatus, frame = 0): string {
	if (settings.textMode === "none") return "";
	if (settings.textMode === "custom") {
		switch (status) {
			case "working":
				return settings.customWorking;
			case "actionRequired":
				return settings.customActionRequired;
			case "finished":
				return settings.customFinished;
			case "error":
				return settings.customError;
		}
	}
	if (settings.textMode === "nerd") {
		return status === "working" ? SPINNER[frame % SPINNER.length] : NERD_MARKS[status];
	}
	return EMOJI_MARKS[status];
}

export function composeTitle(label: string, mark: string): string {
	const parts = ["\u{03C0}"];
	if (mark.length > 0) parts.push(mark);
	if (label.length > 0) parts.push(label);
	return parts.join(" ");
}

export function classifyAgentEnd(messages: readonly unknown[]): "finished" | "error" {
	for (let index = messages.length - 1; index >= 0; index -= 1) {
		const message = messages[index];
		if (typeof message !== "object" || message === null) continue;
		const candidate = message as { role?: unknown; stopReason?: unknown };
		if (candidate.role !== "assistant") continue;
		return candidate.stopReason === "error" ? "error" : "finished";
	}
	return "finished";
}

export function terminalKind(env: NodeJS.ProcessEnv = process.env): TerminalKind {
	const termProgram = env.TERM_PROGRAM?.toLowerCase();
	const term = env.TERM?.toLowerCase();
	return termProgram === "ghostty" || term === "xterm-ghostty" ? "ghostty" : "generic";
}

export function notificationSequence(
	kind: TerminalKind,
	settings: AgentStatusSettings,
	message: string,
): string | undefined {
	if (kind !== "ghostty" || !settings.notifyOnApproval) return undefined;
	const text = sanitizeTerminalText(message, 200);
	return text.length > 0 ? `\u001B]9;${text}\u001B\\` : undefined;
}

export function insideMultiplexer(env: NodeJS.ProcessEnv = process.env): boolean {
	if (env.TMUX || env.STY || env.ZELLIJ || env.HERDR_ENV === "1") return true;
	if (env.CMUX_WORKSPACE_ID || env.CMUX_SURFACE_ID || env.CMUX_REMOTE_TRANSPORT) return true;
	const term = env.TERM?.toLowerCase() ?? "";
	return term.startsWith("tmux") || term.startsWith("screen");
}
