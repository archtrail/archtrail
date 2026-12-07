---

title: Decisions
description: Architecture Decision Records next to the diagrams they explain
order: 12
---

Architecture Decision Records explain why a diagram looks the way it does. archtrail reads them in the [MADR](https://adr.github.io/madr/) and [adr-tools](https://github.com/npryce/adr-tools) formats, gives each one a page, and links it to diagrams and elements. The Decisions tab of this site holds archtrail's own records.

## Where records are found

Records are the `.md` files in the decisions directory and below, except `README`, `index` and `template` files. The directory is, in order:

1. `--decisions <dir>` on the command line;
2. `decisions` in the [config file](../reference/configuration.md) (`false` turns them off);
3. the directory adr-tools records in `.adr-dir`;
4. the first of `docs/adr`, `docs/adrs`, `docs/decisions`, `docs/architecture/decisions`, `docs/architecture/adr`, `doc/adr`, `doc/architecture/decisions`, `adr` and `decisions` that exists.

So a repository that already keeps records in one of the usual places needs no setting.

## What is read

Number, title, status, date and deciders come from the file name, the title (`# 2. Use Kafka`), front matter, `* Status:` lines or a `## Status` section.

```markdown
# 3. Publish order events to Kafka

Date: 2026-02-03

## Status

Accepted

## Context

...
```

## Links to diagrams and elements

- **Diagrams** a record links to, with an ordinary Markdown link to the diagram file (`[checkout](../architecture/payments/checkout.mmd)`), or lists in its front matter (`diagrams: [payments/checkout.mmd]`, relative to the diagrams directory). In a Markdown file with several diagrams, an anchor naming a diagram's heading (`checkout.md#checkout-sequence`) picks that one. The diagram's page gets a Decisions panel, opened with `d`.
- **Elements** a record names in its text, by their name or any synonym. The element's page lists it, and so does the Decisions panel of every diagram the element appears in.

![A diagram with its Decisions panel open: records linked to the diagram and records that name its elements, each with its status and date.](../images/diagram-decisions.png)

The links work on GitHub too, since they are ordinary relative links. A record that lists a diagram that does not exist, or whose front matter cannot be read, is a `decision` warning in `validate`.

## Safety

Raw HTML in a record is shown as text, and links to files that are not on the site become plain text. The site runs under a strict Content Security Policy.
