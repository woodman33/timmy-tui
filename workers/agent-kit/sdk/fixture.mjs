// Deterministic provider transport. It sees the wire request after native SDK serialization.
export function fixtureTransport() {
  let rounds = 0;
  return async (request) => {
    const payload = await request.json();
    const responses = new URL(request.url).pathname.endsWith("/responses");
    const names = (payload.tools ?? []).map(
      (tool) => tool.function?.name ?? tool.name,
    );
    if (names.some((name) => name !== "read_case_catalog"))
      throw new Error("Unexpected fixture tool");
    const input = responses ? payload.input : payload.messages;
    const answer =
      Array.isArray(input) &&
      input.findLast(
        (item) => item.type === "function_call_output" || item.role === "tool",
      );
    const content = answer && (responses ? answer.output : answer.content);
    const finished = content !== undefined && content !== false;
    const text = finished
      ? "Catalog returned: " +
        (typeof content === "string" ? content : JSON.stringify(content))
      : "";
    if (++rounds > 3 || (!finished && !names.includes("read_case_catalog")))
      throw new Error("Fixture did not receive catalog tool");
    if (!responses) {
      const message = finished
        ? { role: "assistant", content: text }
        : {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "call_catalog",
                type: "function",
                function: { name: "read_case_catalog", arguments: "{}" },
              },
            ],
          };
      return Response.json({
        id: "chat_" + rounds,
        object: "chat.completion",
        model: payload.model,
        created: 1,
        choices: [
          {
            index: 0,
            message,
            finish_reason: finished ? "stop" : "tool_calls",
          },
        ],
        usage: { prompt_tokens: 5, completion_tokens: 4, total_tokens: 9 },
      });
    }
    const item = finished
      ? {
          type: "message",
          id: "msg_fixture",
          role: "assistant",
          status: "completed",
          content: [{ type: "output_text", text, annotations: [] }],
        }
      : {
          type: "function_call",
          id: "fc_fixture",
          call_id: "call_catalog",
          name: "read_case_catalog",
          arguments: "{}",
          status: "completed",
        };
    const response = {
      id: "resp_" + rounds,
      object: "response",
      created_at: 1,
      completed_at: 2,
      model: payload.model,
      status: "completed",
      output: [item],
      output_text: text,
      tools: [],
      parallel_tool_calls: false,
      tool_choice: "auto",
      frequency_penalty: null,
      presence_penalty: null,
      top_p: null,
      temperature: null,
      incomplete_details: null,
      error: null,
      instructions: null,
      metadata: null,
    };
    const events = [
      {
        type: "response.output_item.done",
        output_index: 0,
        item,
        sequence_number: 1,
      },
      { type: "response.completed", response, sequence_number: 2 },
    ];
    return new Response(
      events
        .map(
          (e) => "event: " + e.type + "\ndata: " + JSON.stringify(e) + "\n\n",
        )
        .join(""),
      { headers: { "content-type": "text/event-stream" } },
    );
  };
}
