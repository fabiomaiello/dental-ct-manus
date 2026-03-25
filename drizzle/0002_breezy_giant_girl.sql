CREATE TABLE `examTemplates` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`name` varchar(256) NOT NULL,
	`description` text,
	`examType` enum('panoramic','periapical','cbct_full','cbct_segmented','atm','sinus','implant_planning','orthodontic','endodontic','other') NOT NULL DEFAULT 'cbct_full',
	`anatomicalRegion` varchar(256),
	`referenceImages` json,
	`reportStructure` json,
	`aiInstructions` text,
	`checklist` json,
	`sampleReport` text,
	`terminology` json,
	`isPublic` boolean DEFAULT false,
	`isActive` boolean DEFAULT true,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `examTemplates_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `studies` ADD `templateId` int;