import test from "node:test";
import assert from "node:assert/strict";
import { isReaction, reactions, eligibleReactionSql, feedFilters, pulseWindows } from "../lib/comedy.ts";

test("reaction options are distinct and only positive laugh reactions qualify", () => {
  const eligible = Object.keys(reactions).filter(key => reactions[key].eligible);
  assert.deepEqual(eligible,["heart","laugh","hilarious","dead","tears"]);
  assert.equal(eligibleReactionSql,"'heart','laugh','hilarious','dead','tears'");
  assert.equal(new Set(Object.values(reactions).map(reaction => reaction.icon)).size,7);
  assert.equal(isReaction("clown"),true);
  assert.equal(isReaction("toString"),false);
  assert.equal(isReaction(null),false);
});

test("discovery uses simple public feeds and rolling Pulse windows", () => {
  assert.deepEqual(feedFilters,["Latest","Trending"]);
  assert.deepEqual(Object.values(pulseWindows),[86400000,604800000,Infinity]);
});

test("country labels use shared country codes and fall back for private or invalid input",async () => {
  const { authorIdentity } = await import("../lib/world.ts");
  assert.deepEqual(authorIdentity("TR"),{country:"TR",label:"Someone from Turkey"});
  assert.equal(authorIdentity("US").label,"Someone from USA");
  assert.equal(authorIdentity("IN").label,"Someone from India");
  assert.equal(authorIdentity("JP").label,"Someone from Japan");
  assert.deepEqual(authorIdentity(null),{country:null,label:"Someone somewhere"});
  assert.equal(authorIdentity("not-a-country").label,"Someone somewhere");
});

test("translation endpoint validation permits loopback HTTP only for the local adapter", async () => {
  const { localTranslationEndpoint } = await import("../lib/local-config.ts");
  assert.equal(localTranslationEndpoint("http://127.0.0.1:5000/translate")?.hostname,"127.0.0.1");
  assert.equal(localTranslationEndpoint("https://public-mirror.example/translate"),null);
  assert.equal(localTranslationEndpoint("http://name:secret@localhost:5000/translate"),null);
  assert.equal(localTranslationEndpoint("file:///tmp/jokes"),null);
});
