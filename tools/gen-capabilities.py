#!/usr/bin/env python3
"""Generates capabilities.json. The `objects` section is derived from src/settings.ts so the format pane and the
capabilities always match (every slice name in the model becomes a property of its object)."""
import json, re, os
from collections import OrderedDict as O
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = open(os.path.join(root, "src/settings.ts"), encoding="utf-8").read()

# enum item constants:  const X = items([["a","A"], ...]);
enums = {}
for m in re.finditer(r"(?:export\s+)?const (\w+)\s*=\s*items\(\[(.*?)\]\);", src, re.S):
    enums[m.group(1)] = re.findall(r'\["([^"]+)",\s*"([^"]+)"\]', m.group(2))
def inline_items(s):
    return re.findall(r'\["([^"]+)",\s*"([^"]+)"\]', s)

B = {"type": {"bool": True}}; N = {"type": {"numeric": True}}; T = {"type": {"text": True}}
F = {"type": {"fill": {"solid": {"color": True}}}}; FF = {"type": {"formatting": {"fontFamily": True}}}
def E(pairs): return {"type": {"enumeration": [O(value=v, displayName=d) for v, d in pairs]}}

objects = O()
for cm in re.finditer(r"class (\w+) extends SimpleCard \{(.*?)\n\}\n", src, re.S):
    body = cm.group(2)
    nm = re.search(r'^\s*name = "(\w+)";', body, re.M)
    dn = re.search(r'^\s*displayName = "([^"]+)";', body, re.M)
    if not nm: continue
    props = O()
    for line in body.split("\n"):
        line = line.strip()
        if line.startswith(("name =", "displayName =", "slices", "topLevelSlice")): continue
        m = re.match(r"\w+ = (num|toggle|color|fxColor|text)\(\"(\w+)\"", line)
        if m:
            props[m.group(2)] = {"num": N, "toggle": B, "color": F, "fxColor": F, "text": T}[m.group(1)]; continue
        m = re.match(r"\w+ = dropdown\(\"(\w+)\",\s*\"[^\"]*\",\s*(.+)", line)
        if m:
            rest = m.group(2)
            if rest.startswith("items(["):
                pairs = inline_items(rest)
            else:
                pairs = enums[re.match(r"(\w+)", rest).group(1)]
            props[m.group(1)] = E(pairs); continue
        m = re.match(r"\w+ = fontStyle\(\"(\w+)\"", line)
        if m:
            props[m.group(1) + "Bold"] = B; props[m.group(1) + "Italic"] = B; continue
        m = re.match(r"\w+ = new formattingSettings\.FontPicker\(\{ name: \"(\w+)\"", line)
        if m:
            props[m.group(1)] = FF; continue
    objects[nm.group(1)] = O(displayName=dn.group(1), properties=props)

def role(name, display, desc):
    return O(name=name, displayName=display, kind="GroupingOrMeasure", description=desc)
ROLES = ["levels", "value", "target", "extra", "prior", "tooltips"]
roles = [
    role("levels", "Hierarchy levels (Region, Branch, Banker...)", "Required. Put the fields in order from the top level to the lowest level, for example Region, Branch, Banker. One field gives a flat ranked list."),
    role("value", "Primary measure", "Required. The measure the leaderboard ranks by (sales, referrals, conversion...). Drawn with an inline bar."),
    role("target", "Target (optional)", "Optional. Target / budget / plan for the primary measure. Adds the % of target column with a progress bar and colour."),
    role("extra", "Extra measures (up to 3)", "Optional. Up to three more measures shown as columns, each with its own number format."),
    role("prior", "Prior rank / prior period (optional)", "Optional. Either last period's rank number or last period's value of the primary measure. Drives the movement arrows."),
    role("tooltips", "Tooltips", "Optional. Extra fields shown in the hover tooltip."),
]
sel = [O(**{"for": {"in": r}}) for r in ROLES]
caps = O(
    privileges=[],
    dataRoles=roles,
    dataViewMappings=[O(conditions=[O(levels={"max": 6}, value={"max": 1}, target={"max": 1}, extra={"max": 3}, prior={"max": 1})], table=O(rows=O(select=sel, dataReductionAlgorithm={"window": {"count": 30000}})))],
    objects=objects,
    tooltips=O(supportedTypes={"default": True, "canvas": True}, roles=["tooltips"]),
    sorting={"default": {}},
    supportsHighlight=False,
    supportsEmptyDataView=True,
    supportsKeyboardFocus=True,
    supportsMultiVisualSelection=True,
)
with open(os.path.join(root, "capabilities.json"), "w", encoding="utf-8") as f:
    json.dump(caps, f, indent=2, ensure_ascii=False)
    f.write("\n")
print("capabilities.json:", len(objects), "objects,", sum(len(o["properties"]) for o in objects.values()), "properties")
