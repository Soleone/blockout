#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "LevelDesignSwitch.generated.h"

class UBoxComponent;
class UMaterialInterface;
class USceneComponent;
class UStaticMeshComponent;

/**
 * Generic playable lever or hidden trigger that opens or toggles a target actor.
 */
UCLASS(Blueprintable)
class LEVELDESIGNRUNTIME_API ALevelDesignSwitch : public AActor
{
	GENERATED_BODY()

public:
	ALevelDesignSwitch();
	virtual void OnConstruction(const FTransform& Transform) override;
	virtual void BeginPlay() override;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Switch")
	FString PromptLabel = TEXT("Interact");

	/** True for a recessed trigger (e.g. loose brick); false for a standing lever. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Switch")
	bool bIsTrigger = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Switch")
	bool bOneShot = true;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Switch")
	TObjectPtr<AActor> TargetActor;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Switch")
	FString TargetActorLabel;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Switch")
	TObjectPtr<UMaterialInterface> SwitchMaterial;

	UFUNCTION(BlueprintCallable, Category = "LevelDesign|Switch")
	bool Activate();

	UFUNCTION(BlueprintCallable, Category = "LevelDesign|Switch")
	bool IsActivated() const { return bActivated; }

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

	bool bActivated = false;

	AActor* ResolveTarget() const;
	void UpdateVisual();
};
