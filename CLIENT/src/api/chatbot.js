import { getApiUrl } from "../lib/backend";

const API_URL = process.env.REACT_APP_API_URL;

export async function sendChatMessage(message) {
  const token = localStorage.getItem("token");

  const res = await fetch(`${API_URL}/chat/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ message }),
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.error || "Chat request failed");
  }

  return data;
}

export async function streamChatMessage(message, onChunk) {
  const token = localStorage.getItem("token");

  const res = await fetch(`${API_URL}/chat/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ message, stream: true }),
  });

  const contentType = res.headers.get("content-type") || "";

  if (contentType.includes("application/json")) {
    const data = await res.json();
    const answer = data.answer || data.error || "Chat request failed";

    if (!res.ok) {
      throw new Error(answer);
    }

    onChunk?.(answer, answer);
    return { answer };
  }

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(formatChatText(errorText) || "Chat request failed");
  }

  if (!res.body) {
    throw new Error("Streaming is not supported by this browser");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let answer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;

    const chunk = decoder.decode(value, { stream: true });
    answer += chunk;
    onChunk?.(chunk, formatChatText(answer));
  }

  const tail = decoder.decode();
  if (tail) {
    answer += tail;
    onChunk?.(tail, formatChatText(answer));
  }

  return { answer: formatChatText(answer) };
}

export function formatChatText(text) {
  if (!text) return "";

  const trimmed = text.trim();

  try {
    const parsed = JSON.parse(trimmed);
    if (typeof parsed === "string") return parsed;
    if (parsed.answer) return parsed.answer;
    if (parsed.error) return parsed.error;
    if (parsed.message) return parsed.message;
  } catch {
    // Plain streamed text is expected.
  }

  return text;
}
