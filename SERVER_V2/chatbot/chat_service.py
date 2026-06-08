"""
chat_service.py — LLM backend for the BMS chatbot.

Provider priority:
  1. Groq  (cloud, free tier) — if GROQ_API_KEY is set
  2. Ollama (local)           — fallback for local development
"""

import json
import logging
import os

import requests

from .prompts import SYSTEM_ROLE, RESPONSE_FORMAT

# ================= CONFIG =================
GROQ_API_KEY = os.getenv("GROQ_API_KEY")
GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
GROQ_MODEL = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")

OLLAMA_URL = "http://localhost:11434/api/generate"
OLLAMA_MODEL = "llama3:8b"

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


def _use_groq():
    """True when a Groq API key is configured (production)."""
    return bool(GROQ_API_KEY)


# =====================================================================
#  Groq (cloud) — OpenAI-compatible chat completions
# =====================================================================

def _groq_generate(user_message: str, context: str) -> str:
    """Non-streaming Groq call."""
    messages = [
        {"role": "system", "content": f"{SYSTEM_ROLE}\n\n{RESPONSE_FORMAT}"},
        {"role": "user", "content": f"SYSTEM DATA:\n{context}\n\nUSER QUESTION:\n{user_message}"},
    ]
    headers = {
        "Authorization": f"Bearer {GROQ_API_KEY}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": GROQ_MODEL,
        "messages": messages,
        "temperature": 0.3,
        "top_p": 0.9,
        "stream": False,
    }

    resp = requests.post(GROQ_URL, headers=headers, json=payload, timeout=60)
    resp.raise_for_status()
    data = resp.json()
    return data["choices"][0]["message"]["content"].strip()


def _groq_generate_stream(user_message: str, context: str):
    """Streaming Groq call — yields text chunks."""
    messages = [
        {"role": "system", "content": f"{SYSTEM_ROLE}\n\n{RESPONSE_FORMAT}"},
        {"role": "user", "content": f"SYSTEM DATA:\n{context}\n\nUSER QUESTION:\n{user_message}"},
    ]
    headers = {
        "Authorization": f"Bearer {GROQ_API_KEY}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": GROQ_MODEL,
        "messages": messages,
        "temperature": 0.3,
        "top_p": 0.9,
        "stream": True,
    }

    with requests.post(GROQ_URL, headers=headers, json=payload, timeout=60, stream=True) as resp:
        resp.raise_for_status()
        for line in resp.iter_lines(decode_unicode=True):
            if not line or not line.startswith("data: "):
                continue
            data_str = line[len("data: "):]
            if data_str.strip() == "[DONE]":
                break
            try:
                chunk = json.loads(data_str)
                delta = chunk["choices"][0].get("delta", {})
                text = delta.get("content", "")
                if text:
                    yield text
            except (json.JSONDecodeError, KeyError, IndexError):
                continue


# =====================================================================
#  Ollama (local) — original implementation
# =====================================================================

def _ollama_build_prompt(user_message: str, context: str) -> str:
    from .prompts import build_prompt
    return build_prompt(user_message, context)


def _ollama_generate(user_message: str, context: str) -> str:
    """Non-streaming Ollama call."""
    prompt = _ollama_build_prompt(user_message, context)
    payload = {
        "model": OLLAMA_MODEL,
        "prompt": prompt,
        "stream": False,
        "options": {"temperature": 0.3, "top_p": 0.9},
    }

    resp = requests.post(OLLAMA_URL, headers={"Content-Type": "application/json"},
                         json=payload, timeout=120)
    resp.raise_for_status()
    raw = resp.json().get("response", "").strip()
    return post_process_response(raw)


def _ollama_generate_stream(user_message: str, context: str):
    """Streaming Ollama call — yields text chunks."""
    prompt = _ollama_build_prompt(user_message, context)
    payload = {
        "model": OLLAMA_MODEL,
        "prompt": prompt,
        "stream": True,
        "options": {"temperature": 0.3, "top_p": 0.9},
    }

    full_output = []
    with requests.post(OLLAMA_URL, headers={"Content-Type": "application/json"},
                       json=payload, timeout=120, stream=True) as resp:
        resp.raise_for_status()
        for line in resp.iter_lines(decode_unicode=True):
            if not line:
                continue
            try:
                chunk = json.loads(line)
            except json.JSONDecodeError:
                continue
            text = chunk.get("response", "")
            if text:
                cleaned = text.replace("**", "")
                full_output.append(cleaned)
                yield cleaned
            if chunk.get("done"):
                break

    if not "".join(full_output).strip():
        yield "No meaningful response generated."


# =====================================================================
#  Public API — auto-selects provider
# =====================================================================

def generate_llm_response(user_message: str, context: str) -> str:
    """Return a complete LLM response string."""
    try:
        if _use_groq():
            logger.info("[Chatbot] Using Groq (%s)", GROQ_MODEL)
            return _groq_generate(user_message, context)
        else:
            logger.info("[Chatbot] Using Ollama (%s)", OLLAMA_MODEL)
            return _ollama_generate(user_message, context)

    except requests.exceptions.Timeout:
        return "LLM timeout: Model took too long to respond."
    except requests.exceptions.ConnectionError:
        provider = "Groq" if _use_groq() else "Ollama"
        return f"Cannot connect to {provider} LLM service."
    except requests.exceptions.RequestException as e:
        return f"LLM service error: {str(e)}"
    except Exception as e:
        logger.error("Unexpected error: %s", e)
        return "Unexpected error occurred while generating response."


def generate_llm_response_stream(user_message: str, context: str):
    """Yield text chunks as they arrive from the LLM."""
    try:
        if _use_groq():
            logger.info("[Chatbot] Streaming via Groq (%s)", GROQ_MODEL)
            yield from _groq_generate_stream(user_message, context)
        else:
            logger.info("[Chatbot] Streaming via Ollama (%s)", OLLAMA_MODEL)
            yield from _ollama_generate_stream(user_message, context)

    except requests.exceptions.Timeout:
        yield "LLM timeout: Model took too long to respond."
    except requests.exceptions.ConnectionError:
        provider = "Groq" if _use_groq() else "Ollama"
        yield f"Cannot connect to {provider} LLM service."
    except requests.exceptions.RequestException as e:
        yield f"LLM service error: {str(e)}"
    except Exception as e:
        logger.error("Unexpected streaming error: %s", e)
        yield "Unexpected error occurred while generating response."


# ================= POST PROCESSING =================
def post_process_response(text: str) -> str:
    """Cleans and standardizes LLM output."""
    if not text:
        return ""
    return text.replace("**", "").strip()
