// The bag's pure half (lib/bag.js). Run with the site's tests: npm test.

import { describe, expect, it } from 'vitest';
import { addItem, cleanLink, countItems, groupByStore, inBag, makeItem, MAX_ITEMS, readBag, removeItem, setQty, totalOf } from '../lib/bag.js';

const item = (link, price = 10, qty = 1) => makeItem({ link, name: 'Thing', price, qty });

describe('cleanLink', () => {
  it('drops tracking and keeps the colour and size', () => {
    expect(cleanLink('https://a.com/p?color=red&utm_source=x&gclid=1&size=9')).toBe('https://a.com/p?color=red&size=9');
    expect(cleanLink('https://a.com/p?v=a%20b')).toBe('https://a.com/p?v=a%20b');
    expect(cleanLink('https://a.com/p#sku=2')).toBe('https://a.com/p#sku=2');
  });
  it('never keeps a sign-in, and refuses what is not a web page', () => {
    expect(cleanLink('https://me:secret@a.com/p')).toBe('https://a.com/p');
    for (const bad of ['javascript:alert(1)', 'chrome://settings', 'file:///x', '', null]) expect(cleanLink(bad)).toBeNull();
  });
});

describe('makeItem', () => {
  it('keeps an item with no price, and never invents one', () => {
    expect(makeItem({ link: 'https://www.shop.com/x', name: ' A  lamp ' })).toMatchObject({ host: 'shop.com', name: 'A lamp', price: null, qty: 1 });
    for (const price of [0, -1, NaN, '12']) expect(item('https://a.com/', price).price).toBeNull();
  });
  it('keeps a picture and a site icon only from https', () => {
    expect(makeItem({ link: 'https://a.com/', name: 'x', image: 'https://a.com/p.jpg', icon: 'https://a.com/i.png' })).toMatchObject({ image: 'https://a.com/p.jpg', icon: 'https://a.com/i.png' });
    expect(makeItem({ link: 'https://a.com/', name: 'x', image: 'data:x', icon: 'javascript:1' })).toMatchObject({ image: '', icon: '' });
  });
  it('needs a link and a name', () => {
    expect(makeItem({ link: 'https://a.com/', name: ' ' })).toBeNull();
    expect(makeItem({ link: 'about:blank', name: 'x' })).toBeNull();
  });
});

describe('the bag', () => {
  it('holds each page once, newest first', () => {
    let bag = addItem([], item('https://a.com/1'));
    bag = addItem(bag, item('https://b.com/2'));
    expect(addItem(bag, item('https://a.com/1?utm_medium=mail'))).toBe(bag);
    expect(bag.map((i) => i.host)).toEqual(['b.com', 'a.com']);
    expect(inBag(bag, 'https://a.com/1?fbclid=9')).toBe(true);
    expect(removeItem(bag, 'https://a.com/1')).toHaveLength(1);
  });
  it('stops at its limit', () => {
    let bag = [];
    for (let i = 0; i < MAX_ITEMS + 5; i += 1) bag = addItem(bag, item(`https://a.com/${i}`));
    expect(bag).toHaveLength(MAX_ITEMS);
  });
  it('adds up in cents, times quantity, and counts what has no price', () => {
    let bag = [item('https://a.com/1', 0.1), item('https://a.com/2', 0.2), item('https://b.com/3', null)];
    expect(totalOf(bag)).toEqual({ dollars: 0.3, unpriced: 1 });
    bag = setQty(bag, 'https://a.com/1', 3);
    expect(totalOf(bag).dollars).toBe(0.5);
    expect(countItems(bag)).toBe(5);
    expect(setQty(bag, 'https://a.com/1', 0)[0].qty).toBe(1);
  });
  it('groups by store', () => {
    const groups = groupByStore([item('https://a.com/1', 5), item('https://b.com/2', 7), item('https://www.a.com/3', 6)]);
    expect(groups.map((g) => [g.host, g.items.length, g.dollars])).toEqual([['a.com', 2, 11], ['b.com', 1, 7]]);
  });
  it('drops malformed and repeated entries when read back', () => {
    expect(readBag(undefined)).toEqual([]);
    expect(readBag([null, 'x', { name: 'no link' }, item('https://a.com/1'), item('https://a.com/1')])).toHaveLength(1);
  });
});
