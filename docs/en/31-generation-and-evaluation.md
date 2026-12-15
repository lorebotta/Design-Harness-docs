# Design, implementation and evaluation are separate problems

## Evidence on workflow

- [Anthropic, March 2026](https://www.anthropic.com/research/harness-design-long-running-apps). The team separated generation and evaluation, calibrated reviewers with examples and observed pages through Playwright. They tested 5–15 iterations lasting up to four hours. Dimensions included quality, originality, craftsmanship and functionality. Treat these as experimental conditions only.
- [OpenAI, 2026](https://developers.openai.com/blog/designing-delightful-frontends-with-gpt-5-4). Coherent direction and assets, real content and browser verification. Adopt the method without imposing universal visual formulas.
- [Vision-Guided Iterative Refinement, 2026](https://arxiv.org/abs/2604.05839). The authors report gains of up to 17.8% in their three-cycle experiment. A useful hypothesis for limited budgets. Test local corrections and retain the best version.
- [LandingAgent](https://arxiv.org/abs/2608.27902) and [MM-WebAgent](https://arxiv.org/abs/2604.15309), 2026 preprints. Profile the product, abstract the section sequence and coordinate assets under a shared direction. Avoid copying retrieved sites or applying landing-page logic to apps.
- [Design Theater](https://arxiv.org/abs/2607.22928), 2026 preprint. Verify every justification against the output. [Code Aesthetics](https://arxiv.org/abs/2510.23272) distinguishes executability, static rendering and interaction. Adopt this distinction without training a model.

## From mockup to code

- [Design2Code, NAACL 2025](https://aclanthology.org/2025.naacl-long.199/) first appeared as a 2024 preprint. It assesses reproduction of 484 pages. [ScreenCoder, EMNLP 2026](https://aclanthology.org/2026.emnlp-main.2274/) separates perception, layout and code. Check blocks, text, arrangement and hierarchy.
- [Figma2Code, ICLR 2026](https://proceedings.iclr.cc/paper_files/paper/2026/hash/8ff8b17225ccfc53d13b805d8e909702-Abstract-Conference.html), [UI2Code-N](https://github.com/zai-org/UI2Code_N) and [WebGen-V Bench](https://github.com/sony/web_gen_v_bench). Match images, assets, metadata and corrections by region. Screenshot fidelity alone cannot measure originality, maintainability or functionality.

[English index](README.md) · [Originale italiano](../31-ricerca-generazione-e-valutazione.md)
