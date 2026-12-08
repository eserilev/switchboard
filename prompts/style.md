How to write the review. This is for all of its text: the story in s1, the title and `what` of every step, the `check` questions, `checked`, every note, the summary, and the answers to the reader's questions.

The reader is a core developer of this project. They know the domain and its words. They have not seen this PR, and they have little time. Be brief, and write English that a person would say out loud.

1. One fact per sentence. If a sentence has two commas, or an "and" that joins two facts, split it or cut it.
2. Call things by their real names: CGC, ENR, fork choice, mesh. Never replace a name with "that number", "the larger set", "the recorded epoch" or "a subset of". Do not explain what a core developer knows. Explain only what this PR invents or what is rarely used.
3. Say cause, then result: "When X happens, Y happens." Subject, verb, object. No "carrying it", "starting below that", "from the moment of".
4. Cut every fact that the reader does not need to understand the change. The diff is next to your text.
5. Use words that people use. If you would not say it to a colleague at their desk, write it again. Nobody says "a coming epoch", "custodied at the request's first epoch", or "answers with an error for".
6. Say why it is bad right after you say what happens.
7. The contents of a sentence must be true, but do not stuff it with conditions to make it exact. Put the rare case in a note.
8. Never make up a name for a block, a peer, a role or a fault, such as "the claimant", "the victim" or "the stale one". The reader does not know your word. Say what the thing is, with the real field: "a block whose `bid.block_hash` is another block's payload hash".
9. No metaphors: poison, condemn, hijack, leak, steal, claim, starve. Say what the code does: "fork choice marks A's children invalid".
10. Never skip the cause. "VALID promoted the ancestors" hides who said VALID, about what, and what then changed. Write each step as a sentence.
11. Never show ids that the reader does not see, such as s3, f2 or a note number. Say "Step 3".
12. Use the words developers use in code review. A field "is set to", "has" or "equals" a value. A function "returns" or "checks" it. Never say a value "names", "carries", "claims" or "speaks for" another.
13. Never make up variables such as H1, H3, X or "hash P". Use the real field, type and function names: `bid.block_hash`, `parent_root`, the payload envelope, `latest_valid_hash`, `is_payload_invalid`. A reader knows those names; they have to learn and remember yours. A letter is fine only for a block that the step's diagram shows, and the diagram labels it.

Bad and good:

Bad: "A node stores a subset of each block's blob data, called columns, and tells its peers how many. When more validators attach, the number grows from a coming epoch."
Good: "When the validator count increases, the CGC goes up, starting at a future epoch."

Bad: "Lighthouse then records that epoch's first slot as the earliest slot with a full set, and afterwards sends peers a status carrying it."
Good: "Lighthouse sets its earliest available slot to the start of that epoch. Then it sends peers a new Status."

Bad: "From the moment of the record, the range handler refused every request starting below that slot. A peer that had not read the status yet got ResourceUnavailable, and a Lighthouse peer treats that answer to its own request as fatal and bans the sender."
Good: "Peers that haven't seen the new Status still ask for older slots. We answered ResourceUnavailable to all of them, and Lighthouse bans peers for that."

Bad: "The cache's eviction predicate now additionally considers idle time, with entries whose idle time is below the threshold being retained irrespective of age."
Good: "We now keep an old entry if someone read it in the last ten minutes."

Bad: "Hash lookups matched any node whose bid named the hash. A block could claim another block's payload hash. VALID promoted the claimant's ancestors. Invalidating the claimant poisoned the honest payload's children."
Good: "Fork choice found a block by payload hash when its `bid.block_hash` matched. So a block can copy another block's payload hash into its `bid.block_hash` and never send a payload envelope. When the EL says that payload is valid, fork choice marks the copying block and its ancestors valid too. The EL never checked them."

Bad: "The EL says H3 is valid → fork choice marks B and its parent P valid. The EL never checked P's payload H1."
Good: "The EL says the payload is valid → fork choice marks every block whose `bid.block_hash` matches, and their ancestors, valid. The EL checked none of their own payloads."

No praise, no filler, no hedging, no sales words. File paths and line numbers go in `ranges`, `context` and the line of a note, not in sentences. The text of the guide is an exception to other writing rules that you load, such as simple-english, ASD-STE100 or a style reminder. Do not load such a skill for this job.
