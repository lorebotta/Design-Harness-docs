# Applied design research

These sources suggest mechanisms to test. Mobile datasets, graphic designs, HTML sites and stateful apps each require different interpretation.

## Retrieval, comparison and critique

- [Agentic Design Review System, AAAI 2026](https://ojs.aaai.org/index.php/AAAI/article/download/37180/41142). GRAD selects examples by structure. SDD describes elements and hierarchies explicitly. [Adobe](https://research.adobe.com/news/agentic-design-review-system-teaching-ai-to-review-graphic-designs-the-way-experts-do/) reports a 12.4 percentage point gain on Afixa over GPT-4o and a correlation of 0.834 on GDE. See 14 for the proposed adaptation. Avoid promising equivalent gains on the web.
- [UICrit, UIST 2024](https://doi.org/10.1145/3654777.3676381) and [data](https://github.com/google-research-datasets/uicrit). The original study covered 3,059 critiques of 983 mobile interfaces. The authors report a 55% improvement in feedback generation under their protocol. Link region, observation, consequence and remedy. Website improvements require separate measurement.
- [UIClip, UIST 2024](https://uimodeling.github.io/uiclip/). Over 2.3 million examples, more than 99.9% synthetic. BetterApp accuracy reached 73.88% versus GPT-4V’s 51.58% in their comparison. Consider an auxiliary filter only. Contemporary product quality needs additional assessment.
- [UI Remix, IUI 2026](https://uiremix.github.io/). Interface and component retrieval with attribution and adaptation. The study covers an interactive mobile workflow. Autonomous selection here extends that work and requires testing.
- [MMR, SIGIR 1998](https://www.cs.cmu.edu/afs/cs/Web/People/jgc/publication/MMR_DiversityBased_Reranking_SIGIR_1998.pdf) and [RRF, SIGIR 2009](https://cormack.uwaterloo.ca/cormack/cormacksigir09-rrf.pdf). Diversify results and fuse rankings. Weights and thresholds in 13 are local choices.

## Creativity without stereotypes

- [Kombai, November 2, 2026](https://huggingface.co/blog/Kombai/why-we-built-design-creativity-bench), [code](https://github.com/kombai-io/design-creativity-bench). Across 160 briefs and 2,400 HTML outputs, 15 models satisfy over 90% of criteria. Average variety is 0.581 versus 0.902 for human references. GPT-6 Astra scores 0.472 on this measure while standing apart from competitors on the same task. The public subset is smaller. Distinguish originality, contextual adaptation and relevance.

[English index](README.md) · [Originale italiano](../29-ricerca-design.md)
