import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { getPluginSettings } from "@oh-my-pi/pi-coding-agent/extensibility/plugins";
import { basename } from "node:path";
import {
	DEFAULT_SETTINGS,
	classifyAgentEnd,
	composeTitle,
	desiredStatus,
	insideMultiplexer,
	notificationSequence,
	parseSettings,
	sanitizeTerminalText,
	statusMark,
	terminalKind,
	type AgentStatus,
	type AgentStatusSettings,
} from "./core";

const PACKAGE_NAME = "omp-agent-status";
const PAINT_INTERVAL_MS = 100;

function disabled(env: NodeJS.ProcessEnv = process.env): boolean {
	const value = env.OMP_AGENT_STATUS?.toLowerCase();
	return value === "0" || value === "false" || value === "off";
}

export default function agentStatus(pi: ExtensionAPI): void {
	if (disabled() || insideMultiplexer() || !process.stdout.isTTY) return;

	pi.setLabel("Agent Status");

	const kind = terminalKind();
	const blockers = new Set<string>();
	let root: ExtensionContext | undefined;
	let settings: AgentStatusSettings = { ...DEFAULT_SETTINGS };
	let state: AgentStatus = "finished";
	let outcome: "finished" | "error" = "finished";
	let agentActive = false;
	let frame = 0;
	let initialization: Promise<boolean> | undefined;
	let rawLabel = "";
	let cleanLabel = "";
	let titleKey = "";
	let titleValue = "";

	function label(ctx: ExtensionContext): string {
		const sessionName = ctx.sessionManager?.getSessionName?.();
		const next = typeof sessionName === "string" && sessionName.trim().length > 0 ? sessionName : basename(ctx.cwd ?? "");
		if (next === rawLabel) return cleanLabel;
		rawLabel = next;
		cleanLabel = sanitizeTerminalText(next);
		return cleanLabel;
	}

	function compose(ctx: ExtensionContext): string {
		const mark = statusMark(settings, state, frame);
		const name = label(ctx);
		const key = `${mark}\u0000${name}`;
		if (key === titleKey) return titleValue;
		titleKey = key;
		titleValue = composeTitle(name, mark);
		return titleValue;
	}

	function paint(): void {
		const ctx = root;
		if (!ctx) return;
		ctx.ui.setTitle(compose(ctx));
		if (state === "working" && settings.textMode === "nerd") frame = (frame + 1) % 10;
	}

	function notify(message: string): void {
		const sequence = notificationSequence(kind, settings, message);
		if (!sequence) return;
		try {
			process.stdout.write(sequence);
		} catch {
			// The terminal went away while the event was settling.
		}
	}

	function apply(): boolean {
		const next = desiredStatus({ agentActive, blockerCount: blockers.size, outcome });
		if (next === state) return false;
		state = next;
		frame = 0;
		paint();
		return true;
	}

	async function claim(ctx: ExtensionContext): Promise<boolean> {
		if (ctx.hasUI !== true) return false;
		if (root !== undefined) return true;
		if (!initialization) {
			initialization = (async () => {
				try {
					settings = parseSettings(await getPluginSettings(PACKAGE_NAME, ctx.cwd));
				} catch {
					settings = { ...DEFAULT_SETTINGS };
				}
				root = ctx;
				ctx.setInterval(paint, PAINT_INTERVAL_MS);
				paint();
				return true;
			})();
		}
		return initialization;
	}

	function notificationLabel(ctx: ExtensionContext): string {
		const name = label(ctx);
		return name.length > 0 ? ` — ${name}` : "";
	}

	pi.on("session_start", async (_event, ctx) => {
		await claim(ctx);
	});

	pi.on("agent_start", async (_event, ctx) => {
		if (!(await claim(ctx))) return;
		blockers.clear();
		agentActive = true;
		outcome = "finished";
		apply();
	});

	pi.on("auto_retry_start", async (_event, ctx) => {
		if (!(await claim(ctx))) return;
		blockers.clear();
		agentActive = true;
		apply();
	});

	pi.on("auto_retry_end", async (event, ctx) => {
		if (event.success || !(await claim(ctx))) return;
		blockers.clear();
		agentActive = false;
		outcome = "error";
		apply();
	});

	pi.on("agent_end", async (event, ctx) => {
		if (!(await claim(ctx))) return;
		if (event.willContinue === true) {
			agentActive = true;
			apply();
			return;
		}

		outcome = classifyAgentEnd(event.messages);
		blockers.clear();
		agentActive = false;
		apply();
	});

	pi.on("tool_execution_start", async (event, ctx) => {
		if (event.toolName !== "ask" || !(await claim(ctx))) return;
		const key = `question:${event.toolCallId}`;
		if (blockers.has(key)) return;
		blockers.add(key);
		apply();
	});

	pi.on("tool_execution_end", async (event, ctx) => {
		if (event.toolName !== "ask" || !(await claim(ctx))) return;
		blockers.delete(`question:${event.toolCallId}`);
		apply();
	});

	pi.on("tool_approval_requested", async (event, ctx) => {
		if (!(await claim(ctx))) return;
		const key = `approval:${event.toolCallId}`;
		if (blockers.has(key)) return;
		blockers.add(key);
		apply();
		notify(`OMP needs approval for ${event.toolName}${notificationLabel(ctx)}`);
	});

	pi.on("tool_approval_resolved", async (event, ctx) => {
		if (!(await claim(ctx))) return;
		blockers.delete(`approval:${event.toolCallId}`);
		apply();
	});

	pi.on("session_shutdown", (_event, ctx) => {
		blockers.clear();
		root = undefined;
		initialization = undefined;
		rawLabel = "";
		cleanLabel = "";
		titleKey = "";
		titleValue = "";
		void ctx;
	});
}
