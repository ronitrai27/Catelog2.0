import Hero from "@/modules/web/components/Hero";
import Section1 from "@/modules/web/components/section-1";
import Section2 from "@/modules/web/components/section-2";
import HowItWorks from "@/modules/web/components/HowItWorks";
import SecuritySection from "@/modules/web/components/SecuritySection";
import CodeDemo from "@/modules/web/components/CodeDemo";
import Global from "@/modules/web/components/Global";
import Integrations from "@/modules/web/components/Integrations";
import Testimonials from "@/modules/web/components/Testimonials";
import McpSection from "@/modules/web/components/McpSection";
import OfferSection from "@/modules/web/components/OfferSection";
import Footer from "@/modules/web/components/Footer";
import { ForceLight } from "@/modules/web/components/ForceLight";

/** Runs while the page is still loading, so a dark system never flashes a dark page first. */
const LIGHT_NOW = "document.documentElement.classList.remove('dark');document.documentElement.classList.add('light');document.documentElement.style.colorScheme='light'";

export default function WebPage() {
  return (
    <Hero>
      <script dangerouslySetInnerHTML={{ __html: LIGHT_NOW }} />
      <ForceLight />
      <Section1 />
      <Section2 />
      <McpSection />
      <OfferSection />
      <HowItWorks />
      <SecuritySection />
      <CodeDemo />
      <Global />
      <Integrations />
      <Testimonials />
      <Footer />
    </Hero>
  );
}
