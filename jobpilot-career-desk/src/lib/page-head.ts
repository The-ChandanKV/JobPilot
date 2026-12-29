export function pageHead(title: string, description: string) {
  return {
    meta: [
      { title: `${title} · JobPilot` },
      { name: "description", content: description },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
    links: [{ rel: "icon", href: "/favicon.ico", type: "image/x-icon" }],
  };
}
