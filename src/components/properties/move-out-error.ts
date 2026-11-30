import type { MoveOutDateError } from "@/lib/move-out-date";

// Message key (Properties namespace) for each reason a move-out date is refused.
export function moveOutErrorKey(error: MoveOutDateError | "alreadyDone" | "notFound" | "invalidPaymentDate" | "duesChanged") {
  switch (error) {
    case "duesChanged":
      return "moveOutErrorDuesChanged";
    case "invalidPaymentDate":
      return "moveOutErrorPaymentDate";
    case "alreadyDone":
      return "moveOutAlreadyDone";
    case "notFound":
      return "moveOutErrorNotFound";
    case "invalidDate":
      return "moveOutErrorInvalidDate";
    case "future":
      return "moveOutErrorFuture";
    case "beforeStart":
      return "moveOutErrorBeforeStart";
    case "overlapsNext":
      return "moveOutErrorOverlapsNext";
    case "laterRentPaid":
      return "moveOutErrorLaterRentPaid";
  }
}
