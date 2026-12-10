import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ознакомление с документами",
  description: "Кабинет ознакомления с документами по охране труда и пожарной безопасности.",
  icons: {
    icon: { url: "/favicon.svg", type: "image/svg+xml", sizes: "any" },
    apple: "/cabinet-192.png",
  },
};

export const viewport: Viewport = { themeColor: "#f6f6f7" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return <html lang="ru"><body>{children}</body></html>;
}
