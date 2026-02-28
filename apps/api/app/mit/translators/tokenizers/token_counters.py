"""Lightweight token counters used by GPT-style translators."""


class deepseekTokenCounter:
    def count_tokens(self, text: str) -> int:
        # Rough heuristic; avoids shipping the DeepSeek tokenizer weights.
        return max(1, len(text))


class ChatGPTTokenCounter:
    def __init__(self, model: str = ""):
        self.model = model

    def count_tokens(self, text: str) -> int:
        try:
            import tiktoken
            try:
                enc = tiktoken.encoding_for_model(self.model)
            except Exception:
                enc = tiktoken.get_encoding("cl100k_base")
            return len(enc.encode(text))
        except Exception:
            return max(1, len(text) // 4)
