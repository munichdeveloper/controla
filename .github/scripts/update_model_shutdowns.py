#!/usr/bin/env python3
"""Merge provider shutdown dates into backend/src/main/resources/model-shutdowns.json.

Usage: update_model_shutdowns.py FEED_JSON TARGET_JSON

FEED_JSON is a download of https://deprecations.info/v1/deprecations.json (MIT).
The feed is scraped by a third party, so its entries are treated as untrusted:
only well-formed ids and dates are taken over, and a human reviews the diff.

Entries are added or updated, never removed. Maintained by hand and kept:
- `effect` ("shutdown", or "rerouted" if the provider answers with the replacement)
- additional `aliases` of a model
- entries with `"locked": true`, where the feed is known to differ from the provider's page
- the sections `nodeDefaults` and `fixedModels`
"""
import json
import re
import sys
from datetime import date

PROVIDERS = {"OpenAI": "openai", "Anthropic": "anthropic", "Google": "google"}
MODEL_ID = re.compile(r"[a-z0-9][a-z0-9.\-]{1,99}")
# Rows of the providers' tables that are products or endpoint variants, not model ids.
NOT_A_MODEL = re.compile(r"dashboard|.*-completions")
SOURCES = {
    "openai": "https://platform.openai.com/docs/deprecations",
    "anthropic": "https://platform.claude.com/docs/en/about-claude/model-deprecations",
    "google": "https://ai.google.dev/gemini-api/docs/deprecations",
}


def is_model_id(value):
    return isinstance(value, str) and MODEL_ID.fullmatch(value) and not NOT_A_MODEL.fullmatch(value)


def aliases(provider, model_id):
    """Anthropic lists dated ids only, but the undated alias (claude-sonnet-4-5) stops working as well."""
    match = re.fullmatch(r"(claude-[a-z]+-\d+-\d{1,2})-\d{8}", model_id) if provider == "anthropic" else None
    return [match.group(1)] if match else []


def feed_models(feed):
    newest = {}
    for entry in feed:
        provider = PROVIDERS.get(entry.get("provider"))
        model_id = entry.get("model_id")
        if not provider or not is_model_id(model_id):
            continue
        try:
            shutdown = date.fromisoformat(entry.get("shutdown_date") or "").isoformat()
        except (TypeError, ValueError):
            continue
        key = (provider, model_id)
        seen = str(entry.get("last_observed") or "")
        if key in newest and newest[key][0] >= seen:
            continue
        newest[key] = (seen, {
            "provider": provider,
            "id": model_id,
            "aliases": aliases(provider, model_id),
            "shutdownDate": shutdown,
            "effect": "shutdown",
            "replacements": [r for r in entry.get("replacement_models") or [] if is_model_id(r)],
            "source": SOURCES[provider],
        })
    return {key: model for key, (_, model) in newest.items()}


def merge(target, feed, today):
    known = {(m["provider"], m["id"]): m for m in target["models"]}
    updates = feed_models(feed)
    if not updates:
        raise SystemExit("The feed contains no usable entry, nothing changed")
    for key, model in updates.items():
        old = known.get(key)
        if old is None:
            continue
        if old.get("locked"):
            if old["shutdownDate"] != model["shutdownDate"]:
                print(f"locked: {model['id']} stays at {old['shutdownDate']}, feed says {model['shutdownDate']}")
            updates[key] = old
            continue
        model["effect"] = old["effect"]
        model["aliases"] = sorted({*old["aliases"], *model["aliases"]})
    merged = sorted({**known, **updates}.values(), key=lambda m: (m["provider"], m["shutdownDate"], m["id"]))
    if merged == target["models"]:
        return False
    target["models"] = merged
    target["updatedAt"] = today
    return True


def render(target):
    """One line per list entry, so that a refresh gives a short, readable diff."""
    parts = []
    for name, value in target.items():
        if isinstance(value, list):
            lines = ",\n".join("    " + json.dumps(item, ensure_ascii=False) for item in value)
            parts.append(f"  {json.dumps(name)}: [\n{lines}\n  ]")
        else:
            parts.append(f"  {json.dumps(name)}: {json.dumps(value, ensure_ascii=False)}")
    return "{\n" + ",\n".join(parts) + "\n}\n"


def main(feed_path, target_path):
    with open(feed_path, encoding="utf-8") as f:
        feed = json.load(f)
    with open(target_path, encoding="utf-8") as f:
        target = json.load(f)
    if merge(target, feed, date.today().isoformat()):
        with open(target_path, "w", encoding="utf-8") as f:
            f.write(render(target))
        print("updated")
    else:
        print("unchanged")


if __name__ == "__main__":
    main(*sys.argv[1:])
