# Receipts for numbers, a plugin for JetBrains IDEs

Coding agents write a lot of text about results, and text goes stale. After a model changed, a README can go on praising last week's
number, and no test and no reviewer notices. In this repository every number has a receipt: a hidden comment that says which field of
[the record](../web/public/record.json) it is and how it is written.

```markdown
the average miss fell from 18<!--=habits.any.product.miss.sheet:.0pt--> to 12<!--=habits.any.product.miss.forecast:.0pt--> points
```

`headwind docs` fills them in and a test compares them. The plugin brings the same check into the editor, while somebody is writing.

| In the editor | |
| --- | --- |
| **A number that differs from the record is an error.** | *The record says 12, not 13.* Alt+Enter writes the right one. |
| **A receipt that leads nowhere is an error.** | *The record has no number at habits.any.product.mis.* |
| **A percentage without a receipt is a warning.** | *Where does 44% come from?* Alt+Enter offers the fields that would be written like this, those that fit the sentence first, or notes that it was written by hand. |
| **Receipts fold to a tick** | so the source reads like the page. A stale one folds to a cross and the right number. |
| **Rest the mouse on a number** | to see its field and the full value. Ctrl or Cmd and a click opens the record there. |

It is built for every JetBrains IDE from 2026.2 on and for every project with a [`.receipts`](../.receipts) file. [First Clear](https://github.com/ajarne/first-clear),
our entry for League of Legends, uses the same receipts with other settings.

## Agents see the same problems

The IDEs have an MCP server that gives a coding agent the problems of a file, as the inspections see them. That is the second reader we had in
mind: an agent that writes a sentence about a result should get *the record says 12, not 13* before a person reads it. Turn it on under
**Settings, AI, MCP Server** (before 2026.3 under **Tools**), connect the agent, and tell it in the [guidelines](../AGENTS.md) to ask for the problems of
every document it changed: `lint_files` for warnings and errors, `get_file_problems` for errors only.

## Install

Take [receipts-1.0.0.zip](release/receipts-1.0.0.zip) and choose **Settings, Plugins, ⚙, Install Plugin from Disk**. The file is not signed, so the IDE
asks once more.

## Build and check

With Python 3.9 or later and an installed IDE, whose compiler and libraries are used. No Gradle, no download.

```sh
python3 jetbrains/build.py /Applications/WebStorm.app             # build, and test what needs no IDE
python3 jetbrains/build.py /Applications/WebStorm.app --verify    # start the IDE without a window on planted mistakes
python3 jetbrains/build.py /Applications/WebStorm.app --verifier verifier-cli-1.411-all.jar    # JetBrains' own check
```

The first line also proves that the plugin (Java) and the pipeline (Python) write every number of these documents the same way:
percentages, points, thousands and ties to the even digit. The last line runs JetBrains'
[plugin verifier](https://github.com/JetBrains/intellij-plugin-verifier). It calls the plugin [compatible](evidence/compatible.md) with IntelliJ IDEA and
PyCharm, both 2026.2.4 and 2026.3.2, and lists no use of deprecated, experimental or internal API.

WebStorm 2026.3.2 ran the second command on December 22, 2026. Its [report](evidence/verified.txt) lists exactly seven planted mistakes in five documents. The three Headwind documents passed cleanly.

## Check both projects

With First Clear checked out alongside Headwind, run this from Headwind on macOS.

```sh
python3 jetbrains/review_pair.py /Applications/WebStorm.app ../first-clear
```

[The test](review_pair.py) runs WebStorm in an isolated profile against disposable copies. It changes Headwind's 18 to 17 and First Clear's 1.75 to 1.74, retaining each annotation. [The result](evidence/review.txt) must contain exactly two corrections across all files, including clean controls. This exercises the inspections without opening the editor or changing either checkout.

| | |
| --- | --- |
| [`Receipts.java`](src/dev/headwind/receipts/Receipts.java) | receipts in a text, Python's number formats, fields that look like a number. No class of the IDE |
| [`Json.java`](src/dev/headwind/receipts/Json.java) | reads the record and remembers where every value stands |
| [`Ledger.java`](src/dev/headwind/receipts/Ledger.java) | finds the record that belongs to a document |
| [`ReceiptInspection.java`](src/dev/headwind/receipts/ReceiptInspection.java) | the two inspections and their quick fixes |
| [`ReceiptFolding.java`](src/dev/headwind/receipts/ReceiptFolding.java), [`ReceiptHover.java`](src/dev/headwind/receipts/ReceiptHover.java), [`GoToRecord.java`](src/dev/headwind/receipts/GoToRecord.java) | the tick, the explanation, the jump |
