CREATE TABLE `guest_funnel_events` (
	`id` int AUTO_INCREMENT NOT NULL,
	`visitorId` varchar(36) NOT NULL,
	`step` varchar(32) NOT NULL,
	`gameId` int,
	`refCode` varchar(16),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `guest_funnel_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `guest_funnel_events_createdAt_idx` ON `guest_funnel_events` (`createdAt`);--> statement-breakpoint
CREATE INDEX `guest_funnel_events_visitorId_idx` ON `guest_funnel_events` (`visitorId`);