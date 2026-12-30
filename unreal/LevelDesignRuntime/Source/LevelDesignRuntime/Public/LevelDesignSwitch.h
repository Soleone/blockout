#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "LevelDesignMove.h"
#include "LevelDesignSwitch.generated.h"

class UBoxComponent;
class UMaterialInterface;
class USceneComponent;
class UStaticMeshComponent;

/**
 * Generic playable lever, hidden trigger, pressure plate or zone that opens, closes or toggles any number of actors.
 */
UCLASS(Blueprintable)
class LEVELDESIGNRUNTIME_API ALevelDesignSwitch : public AActor
{
	GENERATED_BODY()

public:
	ALevelDesignSwitch();
	virtual void OnConstruction(const FTransform& Transform) override;
	virtual void BeginPlay() override;
	virtual void Tick(float DeltaSeconds) override;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Switch")
	FString PromptLabel = TEXT("Interact");

	/** True for a recessed trigger (e.g. loose brick); false for a standing lever. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Switch")
	bool bIsTrigger = false;

	/** Works by itself when someone steps in, as far as Radius. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Switch")
	bool bStepOn = false;

	/** A zone has nothing to see. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Switch")
	bool bInvisible = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Switch", meta=(EditCondition = "bStepOn"))
	float Radius = 60.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Switch")
	TArray<FLevelDesignAction> Actions;

	/** It does nothing until each of these is open, or closed. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Switch")
	TArray<FLevelDesignAction> Needs;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Switch")
	TObjectPtr<UMaterialInterface> SwitchMaterial;

	/** Does all its actions. False when its needs are not met. */
	UFUNCTION(BlueprintCallable, Category = "LevelDesign|Switch")
	bool Activate();

	/** Whether using it would move anything, as long as its needs are met */
	UFUNCTION(BlueprintCallable, Category = "LevelDesign|Switch")
	bool HasEffect() const;

	UFUNCTION(BlueprintCallable, Category = "LevelDesign|Switch")
	void Rebuild();

private:
	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<USceneComponent> Root;

	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<UStaticMeshComponent> BaseMesh;

	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<UStaticMeshComponent> HandleMesh;

	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<UBoxComponent> InteractTrigger;

	/** What it last sent each target to, for classes that can't tell. */
	TMap<TWeakObjectPtr<AActor>, bool> Sent;

	/** Someone stepped in and it has not worked yet. */
	bool bWaiting = false;

	bool IsTargetOpen(AActor& Target) const;
	bool IsOn() const;
	void UpdateVisual();

	UFUNCTION()
	void OnStepIn(UPrimitiveComponent* Overlapped, AActor* Other, UPrimitiveComponent* OtherComp,
		int32 BodyIndex, bool bFromSweep, const FHitResult& Hit);

	UFUNCTION()
	void OnStepOut(UPrimitiveComponent* Overlapped, AActor* Other, UPrimitiveComponent* OtherComp, int32 BodyIndex);
};
