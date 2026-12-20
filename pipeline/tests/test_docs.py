import json

import pytest

from headwind import docs

RECORD = {"a": {"share": 0.4567, "list": [{"n": 12345}]}}


def test_numbers_are_written_in_front_of_their_comments():
    text = "From 1%<!--=a.share--> of **7<!--=a.list.0.n:,.0f-->** rounds (0<!--=a.share:.2f-->)."
    assert docs.filled(text, RECORD) == (
        "From 46%<!--=a.share--> of **12,345<!--=a.list.0.n:,.0f-->** rounds (0.46<!--=a.share:.2f-->)."
    )


@pytest.mark.parametrize("path", docs.files(), ids=lambda p: p.name)
def test_every_number_in_the_documentation_is_current(path):
    text = path.read_text()
    assert docs.filled(text, json.loads(docs.RECORD.read_text())) == text, "run `headwind docs`"
