#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "LevelDesignLadder.generated.h"

class UBoxComponent;
class UInstancedStaticMeshComponent;
class UMaterialInterface;
class USceneComponent;
class UStaticMeshComponent;

/**
 * Generic climbable ladder. Origin sits at the bottom center; rails rise along +Z,
 * climbable front faces +X.
 */
UCLASS(Blueprintable)
class LEVELDESIGNRUNTIME_API ALevelDesignLadder : public AActor
{
	GENERATED_BODY()

public:
	ALevelDesignLadder();
	virtual void OnConstruction(const FTransform& Transform) override;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Ladder")
	float Height = 300.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Ladder")
	float Width = 80.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Ladder")
	float RungSpacing = 32.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Ladder")
	float ClimbSpeed = 240.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Ladder")
	TObjectPtr<UMaterialInterface> LadderMaterial;

	UFUNCTION(BlueprintCallable, Category = "LevelDesign|Ladder")
	FVector GetClimbWorldLocation(float HeightAlongLadder) const;

	UFUNCTION(BlueprintCallable, Category = "LevelDesign|Ladder")
	FVector GetTopExitLocation() const;

	UFUNCTION(BlueprintCallable, Category = "LevelDesign|Ladder")
	FVector GetBottomExitLocation() const;

	UFUNCTION(BlueprintCallable, Category = "LevelDesign|Ladder")
	void Rebuild();

private:
	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<USceneComponent> Root;

	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<UStaticMeshComponent> LeftRail;

	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<UStaticMeshComponent> RightRail;

	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<UInstancedStaticMeshComponent> Rungs;

	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<UBoxComponent> ClimbTrigger;
};
