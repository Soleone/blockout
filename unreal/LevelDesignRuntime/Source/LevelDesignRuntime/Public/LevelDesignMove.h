#pragma once

#include "CoreMinimal.h"
#include "LevelDesignMove.generated.h"

class AActor;

UENUM(BlueprintType)
enum class ELevelDesignMove : uint8
{
	Open,
	Close,
	Toggle
};

/** One thing a switch does: open, close or toggle a door, or send a lift to its far end or back. */
USTRUCT(BlueprintType)
struct LEVELDESIGNRUNTIME_API FLevelDesignAction
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign")
	TObjectPtr<AActor> Target;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign")
	ELevelDesignMove Move = ELevelDesignMove::Open;
};

namespace LevelDesign
{
/**
 * Opens or closes this plugin's doors and lifts, or an actor of any other class that has SetOpen(bool), SetMoved(bool),
 * SendTo(float), or Open and Close, or that only collapses and mends. False when it has none of them.
 */
bool SetOpen(AActor& Target, bool bOpen);

/** Unset when the class has no way to tell. */
TOptional<bool> IsOpen(AActor& Target);
}
