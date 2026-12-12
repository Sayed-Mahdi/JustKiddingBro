"""Optional development-only Translator endpoint using a locally installed M2M100 model."""

import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import ctranslate2
import sentencepiece


LANGUAGES = set("ar bn de en es fr hi id it ja ko nl pl pt ru th tr ur vi zh".split())
MODEL_DIR = Path(os.environ["JKB_TRANSLATION_MODEL_DIR"])
TOKENIZER = sentencepiece.SentencePieceProcessor(
    model_file=str(MODEL_DIR / "sentencepiece.bpe.model"),
)
TRANSLATOR = ctranslate2.Translator(str(MODEL_DIR), device="cpu", compute_type="int8",
                                     inter_threads=2, intra_threads=5, max_queued_batches=4)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        # Never log input text or query strings.
        return

    def reply(self, status, data):
        payload = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        try:
            self.wfile.write(payload)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_GET(self):
        self.reply(200 if self.path == "/health" else 404, {"ready": self.path == "/health"})

    def do_POST(self):
        if self.path != "/translate":
            self.reply(404, {"error": "Not found"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 8192:
                raise ValueError()
            data = json.loads(self.rfile.read(length))
            source, target, text = data["source"], data["target"], data["q"]
            if source not in LANGUAGES or target not in LANGUAGES or not isinstance(text, str) or not 0 < len(text) <= 500:
                raise ValueError()
        except (ValueError, KeyError, TypeError, AttributeError):
            self.reply(400, {"error": "Unsupported translation request"})
            return
        try:
            tokens = ["__" + source + "__", *TOKENIZER.encode(text, out_type=str), "</s>"]
            result = TRANSLATOR.translate_batch(
                [tokens], target_prefix=[["__" + target + "__"]], beam_size=3, max_decoding_length=160,
            )[0].hypotheses[0]
            self.reply(200, {"translatedText": TOKENIZER.decode(result[1:]), "detectedLanguage": {"language": source}})
        except RuntimeError:
            self.reply(503, {"error": "Translation unavailable"})


if __name__ == "__main__":
    if os.environ.get("VERCEL") or os.environ.get("NODE_ENV") == "production":
        sys.exit("This local translator cannot be used in a hosted environment.")
    with ThreadingHTTPServer(("127.0.0.1", int(os.environ.get("JKB_LOCAL_TRANSLATOR_PORT", "3104"))), Handler) as server:
        print("Local translator listening on http://127.0.0.1:" + str(server.server_port), flush=True)
        server.serve_forever()
