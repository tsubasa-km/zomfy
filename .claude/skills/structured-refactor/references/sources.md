# Sources

Labels: **Canon** = established book, author's own site or official docs. **Peer** = peer-reviewed.
**Preprint** = arXiv, not reviewed. **Vendor** = written by someone selling a related tool.
**Practitioner** = industry blog or experience report.

## Mapping and design

- C4 model — https://c4model.com/ (Canon); Structurizr DSL — https://docs.structurizr.com/dsl;
  Mermaid C4 — https://mermaid.js.org/syntax/c4.html (experimental)
- dependency-cruiser — https://github.com/sverweij/dependency-cruiser; madge — https://github.com/pahen/madge
- Bounded Context — https://martinfowler.com/bliki/BoundedContext.html; context mapping —
  https://github.com/ddd-crew/context-mapping (Canon)
- Event Storming — https://www.eventstorming.com/ (Canon)
- Tornhill, *Your Code as a Crime Scene* 2nd ed. (Canon); code-maat —
  https://github.com/adamtornhill/code-maat; CodeScene hotspots / change coupling docs (Vendor)
- Hexagonal architecture — https://alistair.cockburn.us/hexagonal-architecture/; Clean Architecture —
  https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html (Canon)
- Feature-Sliced Design — https://feature-sliced.design/; Modularizing React apps —
  https://martinfowler.com/articles/modularizing-react-apps.html (Canon)
- zustand slices — https://zustand.docs.pmnd.rs/guides/slices-pattern (Canon)
- Consumer-driven contracts — https://martinfowler.com/articles/consumerDrivenContracts.html (Canon)

## Safe change

- Characterization testing — https://michaelfeathers.silvrback.com/characterization-testing (Canon)
- Strangler Fig — https://martinfowler.com/bliki/StranglerFigApplication.html; Branch by Abstraction —
  https://martinfowler.com/bliki/BranchByAbstraction.html; Parallel Change —
  https://martinfowler.com/bliki/ParallelChange.html (Canon)
- Mikado Method — https://www.methodsandtools.com/archive/mikado.php (Canon)
- Refactoring catalogue — https://refactoring.com/catalog/ (Canon)
- Codemods for API refactoring — https://martinfowler.com/articles/codemods-api-refactoring.html;
  ts-morph — https://ts-morph.com/; jscodeshift — https://github.com/facebook/jscodeshift

## Guardrails

- Fitness functions — https://www.thoughtworks.com/radar/techniques/architectural-fitness-function (Canon)
- eslint-plugin-boundaries — https://github.com/javierbrea/eslint-plugin-boundaries; tsarch —
  https://github.com/ts-arch/ts-arch; knip — https://knip.dev
- ADRs — https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions; https://adr.github.io/

## Agents and refactoring

- RefactorBench, ICLR 2025 — https://arxiv.org/abs/2503.07832 (Peer): 22% vs 87%; explicit state +43.9%
- Zhu, Tsantalis, Rigby 2026 — https://arxiv.org/abs/2605.02741 (Preprint): agent code grows bloated
  and coupled; prompting doesn't fix it
- Hou et al., ICML 2026 workshop — https://icml.cc/virtual/2026/67974 (Workshop): agent-written code
  makes later tasks fail more often
- LLM refactoring safety — https://arxiv.org/abs/2411.04444 (Preprint); modularization smells —
  https://arxiv.org/abs/2411.02320 (Preprint)
- Architecture erosion under LLMs — https://arxiv.org/abs/2512.04273 (Preprint)
- CodeScene, Refactoring vs Refuctoring (Vendor); GitClear AI code quality (Vendor, proxy metric)
- OpenAI, Harness engineering — https://openai.com/index/harness-engineering/ (Practitioner)
- Anthropic, AI code migration — https://claude.com/blog/ai-code-migration (Practitioner, vendor-authored)
- Anthropic, Claude Code in large codebases —
  https://claude.com/blog/how-claude-code-works-in-large-codebases-best-practices-and-where-to-start
- Böckeler, Harness engineering — https://martinfowler.com/articles/harness-engineering.html
- Thoughtworks Radar: anchoring agents to a reference application; using GenAI to understand legacy
  codebases; AI-friendly code design; complacency with AI-generated code
- Airbnb test migration — https://airbnb.tech/?p=366 (Practitioner); Google LLM migrations, FSE 2025 —
  https://arxiv.org/abs/2504.09691 (Peer)
