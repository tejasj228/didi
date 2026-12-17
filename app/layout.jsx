import "antd/dist/reset.css";
import "../common/buttonMotion.css";
import "../common/listingDensity.css";
import "../common/responsive.css";
import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/jetbrains-mono";
import "../styles/global.css";
import "../styles/controls.css";
import "../styles/animations.css";
import Providers from "../components/Providers";

export const metadata = {
  title: "Atelier Capsule — Wardrobe Capsule & 3D Fitting Studio",
  description:
    "Upload your clothes, detect colors and garment types locally on-device, and preview outfits on an interactive 3D studio mannequin.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
