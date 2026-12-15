import assert from "node:assert/strict";
import test, { describe } from "node:test";

import { filterBySearchTerm, filterGroupsBySearch, getHostname, groupByDate, prepSearchTerm } from "./utils.js";

describe("prepSearchTerm", () => {
  test("lowercases", () => {
    assert.equal(prepSearchTerm("Machine Learning"), "machine-learning");
  });

  test("turns spaces into hyphens", () => {
    assert.equal(prepSearchTerm("foo bar"), "foo-bar");
  });

  test("trims surrounding whitespace", () => {
    assert.equal(prepSearchTerm("  news  "), "news");
  });

  test("collapses runs of whitespace, not just single spaces", () => {
    assert.equal(prepSearchTerm("foo  bar"), "foo-bar");
    assert.equal(prepSearchTerm("foo\tbar"), "foo-bar");
    assert.equal(prepSearchTerm("foo \n bar"), "foo-bar");
  });

  test("the empty term stays empty", () => {
    assert.equal(prepSearchTerm(""), "");
  });
});

describe("filterBySearchTerm", () => {
  test("matches a substring, case-insensitively", () => {
    assert.ok(filterBySearchTerm("RELEASE", "Alpha release"));
    assert.ok(filterBySearchTerm("alpha rel", "Alpha release"));
  });

  test("an empty term matches everything", () => {
    assert.ok(filterBySearchTerm("", "Anything at all"));
    assert.ok(filterBySearchTerm("", null));
  });

  test("a spaced term matches a hyphenated title and vice versa", () => {
    assert.ok(filterBySearchTerm("machine learning", "Machine-Learning"));
    assert.ok(filterBySearchTerm("machine-learning", "Machine Learning"));
  });

  test("whitespace around and inside the term doesn't break the match", () => {
    assert.ok(filterBySearchTerm("daily ", "Daily News"));
    assert.ok(filterBySearchTerm("  daily", "Daily News"));
    assert.ok(filterBySearchTerm("foo  bar", "foo-bar"));
  });

  test("a non-matching term returns false", () => {
    assert.ok(!filterBySearchTerm("cooking", "Alpha release"));
    assert.ok(!filterBySearchTerm("alphax", "Alpha release"));
  });

  test("a null title never matches text, and never crashes", () => {
    assert.ok(!filterBySearchTerm("anything", null));
  });
});

describe("filterGroupsBySearch", () => {
  const groups = [
    {
      label: "Today",
      items: [
        {
          title: "Alpha release",
          url: "https://a.example/1",
          feedTitle: "Tech Digest",
          date: "2026-01-01",
          read: false,
        },
        {
          title: null,
          url: "https://b.example/untitled",
          feedTitle: null,
          date: "2026-01-01",
          read: false,
        },
      ],
    },
    {
      label: "Yesterday",
      items: [
        {
          title: "Garden notes",
          url: "https://c.example/2",
          feedTitle: "Weekly",
          date: "2026-01-01",
          read: true,
        },
      ],
    },
  ];

  test("matches on the item title", () => {
    const result = filterGroupsBySearch(groups, "alpha");
    assert.equal(result.length, 1);
    assert.equal(result[0].label, "Today");
    assert.equal(result[0].items.length, 1);
    assert.equal(result[0].items[0].title, "Alpha release");
  });

  test("matches on the feed title", () => {
    const result = filterGroupsBySearch(groups, "tech");
    assert.equal(result.length, 1);
    assert.equal(result[0].label, "Today");
    assert.equal(result[0].items.length, 1);
  });

  test("a titleless item is findable by the URL shown in its place", () => {
    const result = filterGroupsBySearch(groups, "untitled");
    assert.equal(result.length, 1);
    assert.equal(result[0].items.length, 1);
    assert.equal(result[0].items[0].title, null);
  });

  test("groups with no matches drop out entirely", () => {
    const result = filterGroupsBySearch(groups, "garden");
    assert.equal(result.length, 1);
    assert.equal(result[0].label, "Yesterday");
    assert.deepEqual(filterGroupsBySearch(groups, "zzz"), []);
  });

  test("an empty term keeps every group and item", () => {
    const result = filterGroupsBySearch(groups, "");
    assert.equal(result.length, 2);
    assert.equal(result[0].items.length, 2);
    assert.equal(result[1].items.length, 1);
  });
});

describe("getHostname", () => {
  test("drops a leading www", () => {
    assert.equal(getHostname("https://www.example.com/feed"), "example.com");
  });

  test("strips only the leading www, never one mid-host", () => {
    assert.equal(
      getHostname("https://sub.foo.www.example.com"),
      "sub.foo.www.example.com",
    );
    assert.equal(getHostname("https://www.www.example.com"), "www.example.com");
  });

  test("an unparseable URL comes back untouched", () => {
    assert.equal(getHostname("not a url"), "not a url");
  });
});

describe("groupByDate", () => {
  const item = (date: string, title: string) => ({ date, read: false, title });

  test("items pass through untouched — grouping adds no fields to them", () => {
    const source = [item("2026-01-01", "Alpha"), item("2026-01-01", "Beta")];
    const groups = groupByDate(source);
    assert.deepEqual(groups[0].items, source);
  });

  test("items from the same day land in one bucket, newest first", () => {
    const groups = groupByDate([
      item("2026-01-01T10:00:00Z", "A"),
      item("2026-01-01T09:00:00Z", "B"),
    ]);
    assert.equal(groups.length, 1);
    assert.deepEqual(
      groups[0].items.map((i) => i.title),
      ["A", "B"],
    );
  });
});
