# TPO9: words both sides use

The check (`src/finders.ts`, `src/text.ts`, `src/files.ts`, `src/check*`) and the pretended networks (`src/stand-in/`) judge the same text and files **with code of their own**. That only means something when they mean the same words. These are the words; neither side reads the other's code. Measured by the plan against `twitter-text` 3.1.0 with a trial of these very rules.

**Text**

1. **Address, certain**: `http://` or `https://` in any case, not directly after a letter or digit of ASCII, `@`, `#`, `$`, `_`, `.`, `/`, `-`; a host of labels (letters with accents to U+024F, digits, `-` inside); the last label is in the list of the package `tlds`; no user info, no `_` in the host; a port may follow. Then path, query and fragment of letters (as above), digits and `. _ ~ : / ? # @ ! $ & ' * + , ; = % -`. It ends at the last letter, digit or `_ = # / -`. Brackets and every other sign end it.
2. **Address, doubtful**: the same without `http(s)://` (`ours.example.com/a`). `today.Come` is none: `come` is not in the list. A mail address holds none.
3. **Mail address**: signs other than white space and `@ < > ( ) " , ; :`, one `@`, a host with a dot and a last label of at least two letters.
4. **Hashtag**: `#` or `＃`, not after a letter, digit, mark, `_`, `&` or `/`; then letters, marks, digits, `_` with at least one letter among them; not inside an address. So `#1` and `a#b` are none.
5. **Mention**: `@` or `＠`, not after a letter, digit, mark, `_`, `@`, `.`, `-` or `+`; then ASCII letters, digits, `_` and inner dots; not inside an address or mail address. A dot at the end does not belong to it.
6. **Phone number**: begins with `+`, `(+`, `0` or `(0`, 6 to 15 digits with at most two of space, no-break space, `. - / ( )` between them; or three, three and four digits with a separator (`(555) 123-4567`). No letter or digit touches it. No date (`01.02.2027`) and nothing inside an address.
7. **Well-formed**: no half of a surrogate pair. **Empty**: nothing left after white space and the signs U+200B, 2060, FEFF, 00AD are taken away.

**Counting**

8. `utf16`: the length of the string. `codepoint`: its code points.
9. `x_weighted`: on the text in NFC. A certain address counts 23. A doubtful one counts the larger of 23 and its own weight. One emoji as `emoji-regex` finds it counts 2, however many code points it has. Any other code point counts 1 from 0 to 4351, 8192 to 8205, 8208 to 8223, 8242 to 8247, else 2. The ranges are those of X's own library (`twitter-text` 3.1.0, configuration version 3). `packages/posts/test/x-weights.json` holds 112 texts with the weight that library gave on 24 December 2026; `exact: false` marks the few where this rule counts more. Known the other way: the eye in a speech bubble (U+1F441 …) counts 2 here and 5 there; at worst X refuses such a post.

**Files**

10. **Form**: no file `text`, one picture `picture`, several `pictures`, one video `video`; anything else is no form and is refused.
11. **Proportions of a picture**: width divided by height of the finished file, from `ratioFrom` to `ratioTo`, both included, exactly (no tolerance).
12. **Proportions of a video** (it goes as it is): right when a file one pixel wider or narrower and one pixel higher or lower could be right: `(width + 1) / (height - 1) >= ratioFrom` and `(width - 1) / (height + 1) <= ratioTo`. So 607 × 1080 is 9:16.
13. **`oneRatio`**: a picture has the proportions of the first when, with one pixel more or less on its sides, they can be equal: `(w + 1) * h1 >= w1 * (h - 1)` and `(w - 1) * h1 <= w1 * (h + 1)`.
14. **The limit that counts** is the smaller of the network's number and `OUR_LIMITS` (picture bytes, longest side, video bytes, request bytes). Every number is included: a file exactly at it is right.

**Link**

15. `link` of a document stands in the text when the text holds that very address, sign for sign, as an address of rule 1. Where `rules.link[form]` is `in_text` it has to stand there; where it is `field` it goes into `SendPlan.link`; where it is `none` there is none.
