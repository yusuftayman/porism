---------------------------- MODULE Checkout ----------------------------
(***************************************************************************)
(* placeOrder in src/checkout.js: the shopper submits, the client sends    *)
(* createOrder, the server may create the order and the response may be    *)
(* lost on the way back; a retryable failure makes the client send again.  *)
(*                                                                         *)
(* FixIdempotency = TRUE is the fixed design: the client sends one         *)
(* idempotency key for every attempt and the server returns the order it   *)
(* already created for that key. Each Mutant* constant breaks one property *)
(* of the fixed design and is that property's negative control.           *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS FixIdempotency, MaxAttempts,
          MutantSuccessOnSend, MutantServerIgnoresKey

VARIABLES ui,        \* "idle" | "submitting" | "success" | "error"
          attempts,  \* createOrder calls sent so far
          wire,      \* "none" | "sent" | "created" | "lost" | "failed"
          orders     \* orders the server created

vars == <<ui, attempts, wire, orders>>

Init ==
    /\ ui = "idle"
    /\ attempts = 0
    /\ wire = "none"
    /\ orders = 0

\* src/checkout.js:16: one attempt of the loop sends createOrder.
Send ==
    /\ wire = "none"
    /\ ui \in {"idle", "submitting"}
    /\ attempts < MaxAttempts
    /\ attempts' = attempts + 1
    /\ wire' = "sent"
    /\ ui' = IF MutantSuccessOnSend THEN "success" ELSE "submitting"
    /\ UNCHANGED orders

\* The server creates the order; with the fixed design a repeated key returns the first one.
ServerCreates ==
    /\ wire = "sent"
    /\ orders' = IF FixIdempotency /\ ~MutantServerIgnoresKey /\ orders > 0 THEN orders ELSE orders + 1
    /\ wire' = "created"
    /\ UNCHANGED <<ui, attempts>>

\* The server answers 5xx or the connection drops before it creates anything.
ServerFails ==
    /\ wire = "sent"
    /\ wire' = "failed"
    /\ UNCHANGED <<ui, attempts, orders>>

\* The order exists but the response times out on the way back.
ResponseLost ==
    /\ wire = "created"
    /\ wire' = "lost"
    /\ UNCHANGED <<ui, attempts, orders>>

\* src/checkout.js:22: a response with an order id ends in success.
ReceiveOrder ==
    /\ wire = "created"
    /\ wire' = "none"
    /\ ui' = "success"
    /\ UNCHANGED <<attempts, orders>>

\* src/checkout.js:24-26: a retryable error sends again while attempts remain, otherwise the shopper sees an error.
ReceiveError ==
    /\ wire \in {"failed", "lost"}
    /\ wire' = "none"
    /\ ui' = IF ui = "success" THEN "success"
             ELSE IF attempts < MaxAttempts THEN "submitting" ELSE "error"
    /\ UNCHANGED <<attempts, orders>>

\* The flow has ended; nothing more happens.
Done ==
    /\ wire = "none"
    /\ ui \in {"success", "error"}
    /\ UNCHANGED vars

Next == Send \/ ServerCreates \/ ServerFails \/ ResponseLost \/ ReceiveOrder \/ ReceiveError \/ Done

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ ui \in {"idle", "submitting", "success", "error"}
    /\ attempts \in 0..MaxAttempts
    /\ wire \in {"none", "sent", "created", "lost", "failed"}
    /\ orders \in 0..MaxAttempts

\* P1-no-duplicate-order: one checkout creates at most one order.
NoDuplicateOrder == orders <= 1

\* P2-success-only-after-order: the shopper sees success only once the order exists.
SuccessOnlyAfterOrder == ui = "success" => orders >= 1

\* Goals: trap invariants whose violation trace is the shortest path to the goal.
GoalOrderPlaced == ~(ui = "success" /\ orders = 1 /\ attempts = 1)
GoalRetryPlaced == ~(ui = "success" /\ attempts = 2)
GoalGivesUp == ~(ui = "error" /\ orders = 0)
=============================================================================
