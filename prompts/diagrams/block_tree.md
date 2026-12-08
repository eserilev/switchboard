  - `block_tree`, for fork choice, reorgs, Gloas payloads and any chain of blocks. Time runs left to right; each block points to its parent. `{"kind": "block_tree", "blocks": [{"id", "slot", "parent", "parent_payload", "payload", "status", "label", "weight", "boost"}], "links": [{"from", "to", "label", "style"}]}`.
    - `parent`: the parent's id, or null for the root. `slot` must be after the parent's slot.
    - `payload` (Gloas): "full", "empty" or "both". One payload shows in the block's box; "both" shows a FULL and an EMPTY node beside the block, as in the fork choice spec. `parent_payload`: "full" or "empty", the payload of the parent this block builds on.
    - `status`: "head", "orphaned", "missing" (withheld), "invalid", "attacker", or leave it out. Mark the head: the app marks its chain. Never mark an ancestor of the head as orphaned, missing or invalid.
    - `weight`: a short value such as "40%"; `boost`: true for proposer boost.
    - `links`: at most 6 other arrows, such as a bid that points at another block's payload: `"to": "A.full"`. `style`: "wrong" (red) for what goes wrong, or "ref".
    - For example, block B arrives late with no payload, and block C reorgs it with proposer boost:
      `{"kind": "block_tree", "blocks": [{"id": "R", "slot": 10, "parent": null, "payload": "full"}, {"id": "B", "slot": 11, "parent": "R", "parent_payload": "full", "payload": "empty", "status": "orphaned", "label": "arrives at 6s", "weight": "20%"}, {"id": "C", "slot": 12, "parent": "R", "parent_payload": "full", "status": "head", "boost": true, "weight": "40%"}]}`
