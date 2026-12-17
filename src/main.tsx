import * as React from "react"
import { createRoot } from "react-dom/client"
import MaroonFintechLanding from "./components/maroon-fintech-landing"
import "./scout.css"

function ScoutSite() {
  return <>
    <MaroonFintechLanding
      brand="scout"
      nav={[
        { label: "The challenge", href: "#about" },
        { label: "What you get", href: "#features" },
        { label: "Research", href: "/workspace.html" },
      ]}
      login={null}
      signup={{ label: "Open Scout", href: "/workspace.html" }}
      backer={null}
      title={"See the competition.\n*Find your opportunity.*"}
      subtitle="AI-powered competitor research for clearer, more confident business decisions."
      primaryAction={{ label: "Start your research →", href: "/workspace.html" }}
      secondaryAction={{ label: "How Scout works", href: "#features" }}
      info={{
        label: "/scout/",
        text: "Scout turns your business idea, location and competitor list into a structured view of the market, with evidence-linked claims and practical next steps.",
      }}
      statCards={[]}
      about={{
        kicker: "The challenge",
        statement: "Good decisions need more than guesswork. Competitor pricing, products, reviews and company details are scattered across the web. Scout {mark} brings sourced findings into one structured workflow so you can see what the evidence supports and what still needs checking.",
        stats: [],
      }}
      features={{
        kicker: "What you get",
        title: "From raw research to *useful direction.*",
        subtitle: "A faster first-pass competitor scan, organised source links and ideas worth validating with customers.",
        cards: [
          { step: "01 / COLLECT", title: "Competitor discovery", description: "Research up to five named competitors for your chosen market and location.", details: ["Products & services", "Pricing", "Public reviews"] },
          { step: "02 / ANALYSE", title: "Evidence-led analysis", description: "Review claims with source links, then separate facts, inferences and opinions.", details: ["Source checks", "Freshness flags", "Evidence gaps"] },
          { step: "03 / ADVISE", title: "Practical next steps", description: "Explore potential gaps and differentiators, with human checks before you act.", details: ["Positioning", "Features", "Marketing"] },
        ],
      }}
      wallet={null}
      spending={null}
      cta={{
        title: "Explore the competition. *Find your next move.*",
        subtitle: "Start with your business idea, launch location and the competitors you want to understand.",
        action: { label: "Open Scout →", href: "/workspace.html" },
      }}
      footer={{
        columns: [
          { title: "Explore", links: [{ label: "What you get", href: "#features" }, { label: "Open Scout", href: "/workspace.html" }] },
          { title: "Research stages", links: [{ label: "Collect", href: "#features" }, { label: "Analyse", href: "#features" }, { label: "Advise", href: "#features" }] },
        ],
        note: "Scout supports decision-making with public web research. Confirm important claims on their original sources and validate customer demand before acting.",
      }}
    />
  </>
}

createRoot(document.getElementById("root")!).render(<ScoutSite />)
