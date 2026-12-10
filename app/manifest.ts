import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Ознакомление с документами",
    short_name: "Ознакомление",
    lang: "ru",
    start_url: "/",
    display: "standalone",
    background_color: "#f6f6f7",
    theme_color: "#f6f6f7",
    icons: [192, 512].map((size) => ({
      src: `/cabinet-${size}.png`, sizes: `${size}x${size}`, type: "image/png",
    })),
  };
}
