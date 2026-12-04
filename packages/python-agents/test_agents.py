"""Exercise the two installed agent harnesses with deterministic models."""

import unittest

from deepagents import create_deep_agent as create_langchain_agent
from langchain_core.language_models.fake_chat_models import FakeMessagesListChatModel
from langchain_core.messages import AIMessage, ToolMessage
from langsmith import tracing_context
from pydantic_ai.messages import ToolReturnPart
from pydantic_ai.models.test import TestModel
from pydantic_deep import create_deep_agent as create_pydantic_agent
from pydantic_deep import create_default_deps


def completed_clips() -> int:
    """Read the number of completed clips in the test fixture."""
    return 2


class ScriptedChatModel(FakeMessagesListChatModel):
    def bind_tools(self, tools, **kwargs):
        # The scripted response below already specifies its tool call.
        return self


class AgentEnvironmentTest(unittest.TestCase):
    def test_pydantic_deep_tool_round_trip(self):
        agent = create_pydantic_agent(
            model=TestModel(call_tools=["completed_clips"]),
            tools=[completed_clips],
            workspace=False,
            web_search=False,
            web_fetch=False,
            include_skills=False,
            include_memory=False,
            include_subagents=False,
            cost_tracking=False,
        )
        result = agent.run_sync("Read the fixture.", deps=create_default_deps())
        returns = [
            part.content
            for message in result.all_messages()
            for part in message.parts
            if isinstance(part, ToolReturnPart) and part.tool_name == "completed_clips"
        ]
        self.assertEqual(returns, [2])

    def test_langchain_deepagents_tool_round_trip(self):
        call = {"name": "completed_clips", "args": {}, "id": "fixture-call"}
        model = ScriptedChatModel(
            responses=[
                AIMessage(content="", tool_calls=[call]),
                AIMessage(content="Done."),
            ]
        )
        with tracing_context(enabled=False):
            agent = create_langchain_agent(model=model, tools=[completed_clips])
            result = agent.invoke({"messages": [("human", "Read the fixture.")]})
        returns = [
            message.content
            for message in result["messages"]
            if isinstance(message, ToolMessage) and message.tool_call_id == "fixture-call"
        ]
        self.assertEqual(returns, ["2"])


if __name__ == "__main__":
    unittest.main()
