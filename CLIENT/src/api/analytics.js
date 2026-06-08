import { getApiUrl } from "../lib/backend";

const API = getApiUrl();

export async function fetchAnalyticsStats(days = 30) {
  const res = await fetch(`${API}/analytics/stats?days=${days}`);
  if (!res.ok) throw new Error(`Stats fetch failed: ${res.status}`);
  return res.json();
}

export async function fetchAiReport(batteryId, days = 30) {
  const res = await fetch(`${API}/analytics/ai-report`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${localStorage.getItem("token")}`,
    },
    body: JSON.stringify({ battery_id: batteryId, days }),
  });
  if (!res.ok) throw new Error(`AI report failed: ${res.status}`);
  return res.json();
}
