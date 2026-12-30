import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hide,reason} from '../failures.mjs';
test('keys and addresses never reach a saved log, and ordinary text stays',()=>{
  for(const s of ['ghp_abcdefghijklmnop1234','sk-'+'ant-abcdefghijklmnopqrst','AIzaSyA1234567890abcdefghi','Authorization: Bearer abcdef1234567890','{"api_key":"zzzzzzzzzzzz"}','eyJhbGciOiJI.eyJzdWIiOiIx.c2ln','https://me:hunter2hunter@host.example/x','me.too+x@mail.example.com','-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----'])assert.match(hide(s),/hidden\]/,s);
  assert.doesNotMatch(hide('Authorization: Bearer abcdef1234567890'),/abcdef/);
  assert.equal(hide('in C:\\Users\\Me\\.codex\\h.json, c:/users/me/a and C:\\Users\\Megan','C:\\Users\\Me'),'in ~\\.codex\\h.json, ~/a and C:\\Users\\Megan');
  for(const s of ['turn.completed','input_tokens: 123456789','src/player.gd:12 token = next()','task-1234567890abcdef','@export var speed = 3'])assert.equal(hide(s),s);
});
test('a known failure gets a plain reason that repeats none of the original text',()=>{
  const all=[['You have hit your usage limit, me@x.example',/nothing left/],['Please run /login: OAuth token expired',/sign in again/],['The model gpt-x is not supported',/could not use its model/],["error: unexpected argument '--foo'",/did not accept/],['529 overloaded_error',/busy or down/],['getaddrinfo ENOTFOUND api.example',/could not reach the internet/]];
  for(const [text,want] of all){const r=reason('Codex',text);assert.match(r,want);assert.doesNotMatch(r,/example|gpt-x|--foo/);}
  assert.equal(reason('Codex','something odd'),'');assert.equal(reason('Codex',undefined),'');
});
