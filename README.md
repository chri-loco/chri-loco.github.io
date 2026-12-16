# chri-loco.github.io

Portfolio page: https://chri-loco.github.io/

One static page (`site/`, plain HTML and CSS, no framework, no build): a short introduction with
a portrait, a grid of project cards, and a button you should not click (`site/egg.js`, its
logic tested in `tests/egg.test.mjs`). The projects today:

| Project | What it is |
| --- | --- |
| [llm-gateway](https://github.com/chri-loco/llm-gateway) | OpenAI-compatible LLM proxy: exact and semantic cache, fallback, circuit breaker, budgets, PII masking |
| [job-radar](https://github.com/chri-loco/job-radar) | MCP server over public job boards and a LangGraph agent that extracts and ranks postings against a CV |
| [neuro-tanks](https://github.com/chri-loco/neuro-tanks) | Browser tank game whose enemies are neural networks evolved by a hand-written genetic algorithm ([play](https://chri-loco.github.io/neuro-tanks/)) |

## The page checks itself

Every number on the page is in an element with `data-repo` and `data-quote`: the quote is a phrase
copied from that repository's README. `scripts/check.mjs` fetches each README from `main` and fails
when:

- a quote is no longer in the README (a number changed or the sentence was rewritten);
- the number shown is not part of its own quote;
- a GIF in `site/media/` (`data-source`) differs from the file on the project's `main`;
- an absolute link does not answer with a 2xx or 3xx status.

The workflow (`.github/workflows/pages.yml`) runs the check's unit tests and the check itself on
every push and every Monday, and deploys `site/` to GitHub Pages only when both pass.

```bash
node --test tests/                  # unit tests (Node 26, no dependencies)
node scripts/check.mjs              # check against the live repositories
node scripts/check.mjs --offline    # skip the link check
```

To add a project: copy an `<article class="card" id="<repo>">` in `site/index.html`, set its
`id` to the repository name, put its media in `site/media/` (with `data-repo` and `data-source`
when copied from the repository) and wrap every number in an element with `data-repo` and
`data-quote` set to the README phrase it comes from. The tests check that every quoted number and
every copied file belongs to a card.

To update a number: change it in the project's README first, then copy the new phrase into
`data-quote` and the number into the element. To update a GIF: copy the file from the project's
`docs/media/`.
