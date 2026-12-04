"""Offline and loopback-only checks for Timmy's single-turn Python worker."""

import json
import os
import socket
import subprocess
import sys
import threading
import unittest
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

from python_worker import HARNESSES, TOOL, Job, loopback_endpoint, run

WORKER = Path(__file__).with_name("python_worker.py")
JOB = {"case": "wheel", "catalog": {"operation": "compare-wheel-173"}}


@contextmanager
def chat_fixture(tool=TOOL):
    requests = []

    class Chat(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            req = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            requests.append((self.path, req, dict(self.headers)))
            if any(msg["role"] == "tool" for msg in req["messages"]):
                response = {"role": "assistant", "content": "Wheel catalog reviewed."}
            else:
                response = {"role": "assistant", "content": None, "tool_calls": [
                    {"type": "function", "id": "call-1",
                     "function": {"name": tool, "arguments": "{}"}}
                ]}
            body = json.dumps({"object": "chat.completion", "id": "test", "created": 1,
                               "model": req["model"], "choices": [
                                   {"index": 0, "message": response,
                                    "finish_reason": "tool_calls" if "tool_calls" in response else "stop"}
                               ]}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    with ThreadingHTTPServer(("127.0.0.1", 0), Chat) as http:
        thread = threading.Thread(target=http.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{http.server_port}/v1", requests
        finally:
            http.shutdown()
            thread.join()


class WorkerTest(unittest.TestCase):
    def test_offline_fixtures(self):
        with patch.object(socket.socket, "connect", side_effect=AssertionError("network in fixture")):
            for harness in HARNESSES:
                with self.subTest(harness=harness):
                    result = run(harness, Job(**JOB, model="fixture"))
                    self.assertEqual(result["mode"], "fixture")
                    self.assertEqual(result["toolCalls"], 1)
                    self.assertIn("compare-wheel-173", result["output"])

    def test_local_chat_completions_through_cli(self):
        for harness in HARNESSES:
            with self.subTest(harness=harness), chat_fixture() as (url, requests):
                result = subprocess.run(
                    [sys.executable, "-B", str(WORKER), harness], input=json.dumps({**JOB, "model": "kit-local"}),
                    text=True, capture_output=True, timeout=60,
                    env={**os.environ, "TIMMY_KIT_BASE_URL": url, "OPENAI_CUSTOM_HEADERS": "X-Unused: private-test"},
                )
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(json.loads(result.stdout), {
                    "harness": harness, "model": "kit-local", "mode": "provider",
                    "output": "Wheel catalog reviewed.", "toolCalls": 1,
                })
                self.assertEqual(len(requests), 2)
                for path, body, headers in requests:
                    self.assertNotIn("x-unused", {key.lower() for key in headers})
                    self.assertEqual(path, "/v1/chat/completions")
                    self.assertEqual([t["function"]["name"] for t in body["tools"]], [TOOL])
                reply = next(msg for msg in requests[1][1]["messages"] if msg["role"] == "tool")
                self.assertIn("compare-wheel-173", reply["content"])

    def test_unadvertised_deepagents_tool_is_rejected(self):
        with chat_fixture(tool="task") as (url, requests), patch.dict(os.environ, {"TIMMY_KIT_BASE_URL": url}):
            with self.assertRaisesRegex(ValueError, "unavailable tool"):
                run("langchain-deepagents", Job(**JOB, model="kit-local"))
            self.assertEqual(len(requests), 1)

    def test_endpoint_boundary(self):
        for value in ("https://example.com/v1", "http://user@127.0.0.1/v1", "http://192.0.2.1/v1"):
            with self.subTest(value=value), patch.dict(os.environ, {"TIMMY_KIT_BASE_URL": value}):
                with self.assertRaises(ValueError):
                    loopback_endpoint()


if __name__ == "__main__":
    unittest.main()
