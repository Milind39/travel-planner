"use server";

import { auth } from "@clerk/nextjs/server";
import { prisma } from "../prisma";

export async function reorderItinerary(tripId: string, newOrder: string[]) {
  const { userId } = await auth(); // Clerk auth (await if your version requires it)

  if (!userId) {
    throw new Error("Not authenticated");
  }

  const dbUser = await prisma.user.findUnique({
    where: { clerkUserId: userId },
    select: { id: true },
  });
  if (!dbUser) {
    throw new Error("User record not found");
  }

  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    select: { id: true, userId: true },
  });
  if (!trip || trip.userId !== dbUser.id) {
    throw new Error("Forbidden: you do not own this trip");
  }

  await prisma.$transaction(
    newOrder.map((locationId: string, key: number) =>
      prisma.location.updateMany({
        where: { id: locationId, tripId },
        data: { order: key },
      })
    )
  );
}
