# Rules - what every run follows

- due_window_days: 15
- A machine is **OVERDUE** when its next due date has passed, and **DUE SOON** when it falls within the window.
- Next due date = `last_service` + `interval_days`. Nobody types it by hand.
- Money is in rupees, written with Indian grouping (₹1,25,000). Unknown cost is written FILL IN, never guessed.
- Every overdue item must name its vendor and phone, or say FILL IN so someone chases it.
- Dates are written YYYY-MM-DD.
- Retired machines (`status: retired`) are kept for history and left off the board.
- Plain, short lines: admin staff read these between urgent tasks.
