const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json" },
});

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (!req.headers.get("Authorization")) return json({ error: "Sign in to use Gather music." }, 401);

  const token = Deno.env.get("RIGHTS_FOUNDRY_API_TOKEN");
  if (!token) return json({ error: "Music catalogue is not configured yet." }, 500);

  try {
    const body = await req.json();
    const action = String(body?.action || "");
    const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
    const base = "https://api.therightsfoundry.com";

    if (action === "credits") {
      const response = await fetch(`${base}/v1/credits`, { headers });
      const payload = await response.json();
      return json(payload, response.status);
    }

    if (action === "preview") {
      const trackId = String(body?.track_id || "");
      if (!/^\\d{1,20}$/.test(trackId)) return json({ error: "Choose a valid music track." }, 400);

      const creditResponse = await fetch(`${base}/v1/credits`, { headers });
      const creditData = await creditResponse.json();
      if (!creditResponse.ok) return json({ error: creditData?.error || "Couldn't check music credits." }, creditResponse.status);

      const cost = Number(creditData?.costs?.track_detail ?? 0);
      const spendable = Number(creditData?.api_credits?.spendable ?? 0);
      if (spendable < cost) {
        return json({ error: "There aren't enough music credits to preview this track.", cost, spendable }, 402);
      }

      const response = await fetch(`${base}/v1/tracks/${trackId}`, { headers });
      const payload = await response.json();
      return json({ ...payload, usage: { action: "preview", cost, spendable } }, response.status);
    }

    if (action === "search") {
      const query = String(body?.query || "").trim().slice(0, 200);
      if (query.length < 2) return json({ error: "Enter at least two characters to search." }, 400);

      const creditResponse = await fetch(`${base}/v1/credits`, { headers });
      const creditData = await creditResponse.json();
      if (!creditResponse.ok) return json({ error: creditData?.error || "Couldn't check music credits." }, creditResponse.status);

      const cost = Number(creditData?.costs?.tracks_search_first_page ?? 0);
      const spendable = Number(creditData?.api_credits?.spendable ?? 0);
      if (spendable < cost) {
        return json({ error: "There aren't enough music credits for a new search.", cost, spendable }, 402);
      }

      const params = new URLSearchParams({ search: query, limit: "20", page: "1" });
      const response = await fetch(`${base}/v1/tracks?${params}`, { headers });
      const payload = await response.json();
      const safeTracks = Array.isArray(payload?.data)
        ? payload.data.map(({ asset_url: _assetUrl, peak_data_url: _peakDataUrl, ...track }) => track)
        : payload?.data;
      return json({ ...payload, data: safeTracks, usage: { action: "search", cost, spendable } }, response.status);
    }

    if (action === "sync") {
      const trackId = String(body?.track_id || "");
      if (!/^\\d{1,20}$/.test(trackId)) return json({ error: "Choose a valid music track." }, 400);

      const creditResponse = await fetch(`${base}/v1/credits`, { headers });
      const creditData = await creditResponse.json();
      if (!creditResponse.ok) return json({ error: creditData?.error || "Couldn't check music credits." }, creditResponse.status);

      const cost = Number(creditData?.costs?.sync ?? 0);
      const spendable = Number(creditData?.api_credits?.spendable ?? 0);
      if (spendable < cost) {
        return json({ error: "There aren't enough music credits to license this track.", cost, spendable }, 402);
      }

      const response = await fetch(`${base}/v1/tracks/${trackId}/sync`, {
        method: "POST",
        headers,
      });
      const payload = await response.json();
      return json({ ...payload, usage: { action: "sync", cost, spendable } }, response.status);
    }

    return json({ error: "Unknown music action." }, 400);
  } catch (error) {
    console.error("Gather music function failed:", error);
    return json({ error: "Music service couldn't complete that request. Please try again." }, 500);
  }
});
