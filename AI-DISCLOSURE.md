# AI Disclosure

CyberWords does not use artificial intelligence to answer lookups.

Definitions, translations, synonyms and antonyms come from public linguistic services, not from a language model:

- Google Translate's `gtx` client endpoint
- MyMemory
- Free Dictionary API
- Wiktionary
- Datamuse

Each response is parsed and shown as returned. The app never rewrites, summarises or generates definitions, and there is no model running locally or remotely on its behalf.

## Why this matters for accuracy

A dictionary entry is a citation: a person wrote it and a publisher stands behind it. CyberWords keeps that chain intact, so what you read can be checked at its source. Every result names the service that produced it.

## Where a provider does use AI

Google's translation endpoint may return machine-generated text, which is what any translation service does. It is labelled as an unofficial source in Settings and can be disabled; MyMemory then handles translation alone. CyberWords itself makes no AI calls and holds no model credentials.

## No generated code in the shipped app

The application's source is written and reviewed as normal software. No runtime behaviour depends on an AI service being reachable.
