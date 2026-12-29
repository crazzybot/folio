---
title: "Spec: split a bill"
status: implemented
---
# Spec: split a bill

## Summary

Split is one page: a total and a number of people go in, and what each
person pays comes out. The amounts always add up to the total.

## Input

- **Total**: an amount above zero, with up to two decimals.
- **People**: a whole number, from 2 to 20.

The amounts change as you type. While a field is empty or out of range, the
page says which one, and shows no amounts.

## Splitting

Amounts are counted in whole cents. Everyone pays the total divided by the
number of people, rounded down to the cent.

That can leave a few cents over. {{rule}}

For 50.00 and three people: {{example}}

{{reason}}

## Result

A list with one line per person, and the total under it, so anyone can
check that nothing is missing.

## Out of scope

- Splitting by what each person ordered.
- Currencies: the page shows amounts, without a symbol.

## Plan

- [x] The page: the two fields, and a message for a value out of range ([Input](#input))
- [x] Split the total in whole cents, with a test that the amounts add up ([Splitting](#splitting))
- [x] The cents left over, with a test for 50.00 and three people ([Splitting](#splitting))
- [x] The list of amounts, checked at phone width ([Result](#result))
