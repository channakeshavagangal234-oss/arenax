---
collection: policies
title: Booking policy
roles: PLAYER,FACULTY,OWNER,ADMIN
source: knowledge/booking-policy.md
---

# Booking policy

## How a booking works

1. A player finds a ground, a facility and a court.
2. The player picks a free slot in the calendar.
3. The player picks a purpose: practice, coaching or training.
4. ArenaX creates a booking request with the status PENDING.
5. The facility owner accepts or rejects the request.
6. When the owner accepts, the booking becomes CONFIRMED and the payment is marked PAID in mock mode.

## One slot, one booking

A slot can have only one active booking. The database holds a unique rule on the slot for the statuses PENDING, CONFIRMED and COMPLETED. A second player gets a message that the slot is taken. A blocked or maintenance slot cannot be booked at all.

## Cancellation by a player

A player can cancel a PENDING or CONFIRMED booking before the slot date. A paid booking is marked REFUNDED. A past booking cannot be cancelled. If the booking belongs to a match, cancel the match with the faculty member and the owner instead.

## Rejection by an owner

An owner must give a reason when the request is rejected. The player gets a notification with the reason. The slot becomes free again at once.

## Prices and payment

The price is set per court per hour by the owner. The slot price is copied into the booking when the request is created, so a later price change does not change an existing booking. ArenaX uses a mock payment provider in this release: no card is charged, and the payment record moves to PAID when the owner accepts.

## Practice and match bookings

A practice booking is made by a player for themselves. A match booking is created automatically when two players or two teams accept a challenge and a court was selected in the challenge. The owner sees match bookings on a separate screen and must not change the result of a match.

## No-shows

If a player does not arrive, the owner marks the booking COMPLETED after the slot end time. Repeated no-shows can be reported to support. Support tickets go to the administrator, not to the developers.
