"""Replay a bounded local workflow history through Temporal's actual replay worker."""
import asyncio
import json
from pathlib import Path

from temporalio import workflow
from temporalio.client import WorkflowHistory
from temporalio.worker import Replayer, UnsandboxedWorkflowRunner


@workflow.defn
class ReadCatalog:
    @workflow.run
    async def run(self) -> str:
        return "ready"


async def main():
    history = WorkflowHistory.from_json("local-contract", json.loads(Path(__file__).with_name("history.json").read_text()))
    replayer = Replayer(workflows=[ReadCatalog], workflow_runner=UnsandboxedWorkflowRunner())
    await replayer.replay_workflow(history)
    print("Replayed ReadCatalog history")


if __name__ == "__main__":
    asyncio.run(main())
