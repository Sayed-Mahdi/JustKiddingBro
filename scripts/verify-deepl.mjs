const key = process.env.NOBIO_DEEPL_API_KEY;
if (!key) {
  console.error("Set NOBIO_DEEPL_API_KEY to run the live provider check.");
  process.exit(2);
}

try {
  const response = await fetch("https://api-free.deepl.com/v2/translate", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: { Authorization: "DeepL-Auth-Key " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ text:["Mon réveil et moi ne sommes pas du même avis."], target_lang:"EN-US" }),
  });
  if (!response.ok) throw new Error("Provider returned HTTP " + response.status);
  const { translations } = await response.json();
  if (translations?.[0]?.detected_source_language !== "FR" || !translations[0].text?.trim()) {
    throw new Error("Unexpected provider response");
  }
  console.log("DeepL translated the fixed smoke-test sentence and detected French.");
} catch {
  console.error("DeepL provider check failed. Check the key, connectivity and account quota.");
  process.exitCode = 1;
}
