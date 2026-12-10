// The session contract (round R22): one long-lived program that Timmy can open, send to, read, wait on,
// interrupt and close, whichever engine holds it. The TypeScript mirror is src/session/contract.ts;
// tests/session-contract.test.ts fails when the two drift apart, and vets a plan made by the code against
// #Plan when the `cue` tool is installed.
package session

import "strings"

#Schema: "timmy.session/1"

// Where a session runs. R22 implements "tmux" only. The others are named so that adding one does not
// change the contract: zellij and rmux (Timmy's lane monitor already starts lanes on them), hc (herdr-core),
// acp (the Agent Client Protocol SDK), acpx (the same protocol through its command-line client),
// cloudroom (Timmy's Cloudroom Core adapter) and pi-durable (a Pi harness on Durable Objects).
#Engine: "tmux" | "zellij" | "rmux" | "hc" | "acp" | "acpx" | "cloudroom" | "pi-durable"

// What an engine can do. An engine declares only what it really does; a named-only engine declares nothing.
#Capability: "send" | "keys" | "read" | "wait_quiet" | "wait_match" | "wait_exit" | "wait_status" |
	"interrupt" | "attach" | "status" | "structured_events" | "approvals" | "resume" | "children"

// read_only is offered only by an engine that can enforce it. The tmux engine cannot, and refuses it.
#Mode: "read_only" | "write"

#State: "open" | "ended" | "closed" | "lost"

// A model route: a named endpoint and the model id that endpoint knows. Keys are never part of a route.
#Route: {
	endpoint: =~"^[a-z][a-z0-9-]{0,31}$"
	model:    string & !="" & strings.MaxRunes(200)
}

// What an approval is bound to: the plan's hash is the plan hash an operator approves.
#Plan: {
	schema:  #Schema
	engine:  #Engine
	harness: null | =~"^[a-z][a-z0-9-]{0,31}$"
	program: [string & !="", ...string]
	// relative to the project root; "." is the root. A session never starts outside its project.
	cwd:   string & !="" & !~"^/" & !~"(^|/)\\.\\.(/|$)"
	mode:  #Mode
	route: null | #Route
	// how long an agent may drive it, and how many times it may send. 0 sends = no limit (a person's own session).
	ttl_minutes: int & >=1 & <=1440
	max_sends:   int & >=0 & <=10000
	// whether callers on Timmy's MCP may use it at all
	agents: bool
	// round R24 (slice 4): the program was given one task. `program` then holds the one-task form with its {task} word
	// in place; this is the task's size and hash, never its text.
	task?: {
		sha256: =~"^[0-9a-f]{64}$"
		chars:  int & >=1 & <=4000
	}
}

#Record: {
	schema:    #Schema
	id:        =~"^s_[a-z0-9]{8,24}$"
	plan:      #Plan
	plan_hash: =~"^[0-9a-f]{32}$"
	opened_at: string
	opened_by: "person" | "agent"
	state:     #State
	sends:     int & >=0
	...
}
